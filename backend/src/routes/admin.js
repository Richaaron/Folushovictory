import express from "express";
import { config } from "../config.js";
import { Roles } from "../constants.js";
import { authRequired, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../http.js";
import { generateTeacherUsername, generateStudentId, generateParentUsername } from "../ids.js";
import { generateRandomPassword, generateStudentPin, hashPassword } from "../security.js";
import { createUser, deleteUser, getUserByEmail, getUserByUsername, updateUser } from "../repos/users.js";
import { createStudent, createStudentWithParent, listStudentsByClass, countStudentsByClass, updateStudent, deleteStudent, getStudentById } from "../repos/students.js";
import { createClass, listClasses, updateClass, getClassById, revokeFormTeacherStatus, assignFormClasses } from "../repos/classes.js";
import { validateStudentPayload, validateStudentUpdatePayload, validateEmail } from "../validation.js";
import { createSubject, listSubjects, getSubjectById, deleteSubject } from "../repos/subjects.js";
import { createAssignment, deleteAssignmentsByTeacher, listAssignmentsByClass } from "../repos/assignments.js";
import { upsertNumericScore, listScoresForStudent, migrateScoresToClass } from "../repos/scores.js";
import { getGradingScale, setGradingScale, setTermMeta, getSchoolSettings, setSchoolSettings } from "../repos/config.js";
import { setReleaseStatus } from "../repos/releases.js";
import { publishResults, getPublish } from "../repos/publishes.js";
import { setPrincipalRemark, setTeacherRemark } from "../repos/remarks.js";
// Firebase dependency removed - all database operations use SafeDatabase (Supabase)
import { sendEmail, sendResultReleasedEmail, sendLoginChangeNotificationEmail, sendTeacherCredentialsEmail, sendTeacherRegistrationInvitationEmail, sendStudentCredentialsEmail } from "../services/email.js";
import { buildStudentPinsPdf } from "../services/pinPdf.js";
import { logActivity } from "../services/activityLog.js";
import { performHealthCheck, validateDataIntegrity, getCollectionMetrics, SafeDatabase } from "../firestore-utils/index.js";
import { getIdColumnName } from "../firestore-utils/db-utils.js";
import { generateSimpleRegistrationCode } from "../registrationCodeUtils.js";
import { createRegistrationCode, listRegistrationCodes, revokeRegistrationCode, getRegistrationCodeByCode } from "../repos/registrationCodes.js";

export const adminRouter = express.Router();

async function queryAllDocuments(collectionName, constraints = [], options = {}) {
  const idCol = getIdColumnName(collectionName);
  const pageSize = Math.min(options.pageSize || 1000, 1000);
  let allData = [];
  let lastId = null;
  let hasMore = true;

  while (hasMore) {
    const queryConstraints = [...constraints];
    if (lastId !== null) {
      queryConstraints.push([idCol, ">", lastId]);
    }

    const result = await SafeDatabase.query(collectionName, queryConstraints, {
      ...options,
      pageSize
    });

    allData.push(...result.data);
    hasMore = result.hasMore;
    lastId = result.lastDoc?.[idCol] ?? null;

    if (!hasMore || result.data.length === 0) break;
  }

  return allData;
}

// ==========================================
// ADMIN ACCESS POLICY
// ==========================================
// The Admin role has UNRESTRICTED access to all classes, students, and operations
// regardless of form teacher assignment status.
//
// Key principles:
// - Admins can manage ALL classes even if no form teacher is assigned
// - Admins can access student data for ANY class
// - Admins can publish results for ANY class without teacher approval
// - Admins can add remarks (teacher/principal) for ANY student
// - Admins can release results for ANY student
// - No operation should check or restrict based on formTeacherUsername for admins
// ==========================================

adminRouter.use(authRequired, requireRole(Roles.ADMIN));

// ==========================================
// HEALTH AND MONITORING ENDPOINTS
// ==========================================

adminRouter.get(
  "/health/database",
  asyncHandler(async (req, res) => {
    const [health, integrity, metrics] = await Promise.all([
      performHealthCheck(),
      validateDataIntegrity(),
      getCollectionMetrics()
    ]);

    const isHealthy = health.status === "healthy" && integrity.issuesFound === 0;
    const status = isHealthy ? 200 : 207; // 207 Multi-Status if issues found

    res.status(status).json({
      database: health,
      dataIntegrity: integrity,
      metrics: metrics.metrics,
      timestamp: new Date().toISOString()
    });
  })
);

adminRouter.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const { session, term } = req.query;
    const [studentsCount, teachersCount, classes, schoolSettings] = await Promise.all([
      SafeDatabase.count("students", []),
      SafeDatabase.count("users", [["role", "==", Roles.TEACHER]]),
      listClasses(),
      getSchoolSettings()
    ]);

    const activeTerm = {
      session: schoolSettings.currentSession,
      term: schoolSettings.currentTerm
    };
    const currentSession = session || activeTerm.session;
    const currentTerm = term || activeTerm.term;

    // Calculate "New This Term" (last 30 days for now)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const newThisTerm = await SafeDatabase.count("students", [["createdAt", ">=", thirtyDaysAgo.toISOString()]]);

    // Calculate "Awaiting Results"
    // Fetch all publishes for current term
    const { data: pubDocs } = await SafeDatabase.query(
      "publishes",
      [
        ["session", "==", String(currentSession)],
        ["term", "==", String(currentTerm)]
      ],
      { pageSize: 1000 }
    );
    const publishedClassIds = new Set(pubDocs.map(d => d.classId));
    
    // Sum students of classes that are not published
    let awaitingResults = 0;
    await Promise.all(
      classes.map(async (c) => {
        if (!publishedClassIds.has(c.id)) {
          const count = await SafeDatabase.count("students", [["classId", "==", c.id]]);
          awaitingResults += count;
        }
      })
    );

    let resultStatus = [];
    if (session && term) {
      resultStatus = classes.map((c) => ({
        classId: c.id,
        className: c.name,
        published: publishedClassIds.has(c.id)
      }));
    }

    return res.json({
      counts: {
        students: studentsCount,
        teachers: teachersCount,
        classes: classes.length,
        newThisTerm,
        awaitingResults
      },
      resultStatus,
      activeTerm
    });
  })
);

// Power BI export endpoint removed

// Power BI embed endpoint and helpers removed

adminRouter.post(
  "/teachers",
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    if (!displayName) return res.status(400).json({ error: "A teacher name is required." });
    const email = validateEmail(body.email, true);
    const existingUser = await getUserByEmail(email);
    if (existingUser) {
      return res.status(409).json({ error: "A teacher account already exists with this email address." });
    }

    if (body.subjectIds !== undefined && !Array.isArray(body.subjectIds)) {
      return res.status(400).json({ error: "subjectIds must be an array." });
    }
    const subjectIds = [...new Set((body.subjectIds || []).map((id) => String(id).trim()).filter(Boolean))];
    if (body.formClassIds !== undefined && !Array.isArray(body.formClassIds)) {
      return res.status(400).json({ error: "formClassIds must be an array." });
    }
    const rawFormClassIds = Array.isArray(body.formClassIds)
      ? body.formClassIds
      : (body.formClassId ? [body.formClassId] : []);
    const formClassIds = [...new Set(rawFormClassIds.map((id) => String(id).trim()).filter(Boolean))];
    if (formClassIds.length === 0 && subjectIds.length === 0) {
      return res.status(400).json({ error: "Assign a form class or at least one subject before creating the teacher account." });
    }

    const formClasses = await Promise.all(formClassIds.map((id) => getClassById(id)));
    if (formClasses.some((cls) => !cls)) {
      return res.status(400).json({ error: "One or more selected form classes were not found." });
    }
    if (formClasses.some((cls) => cls.formTeacherUsername)) {
      return res.status(409).json({ error: "One or more selected form classes already have a form teacher." });
    }

    const selectedSubjects = await Promise.all(subjectIds.map((id) => getSubjectById(id)));
    if (selectedSubjects.some((subject) => !subject)) {
      return res.status(400).json({ error: "One or more selected subjects were not found." });
    }

    const normalizeLevel = (value) => {
      const normalized = String(value || "").trim().toUpperCase();
      if (["PRY", "NUR", "PRIMARY"].includes(normalized) || normalized.startsWith("PRE")) return "Primary";
      if (normalized.startsWith("JSS") || normalized.includes("JUNIOR SECONDARY") || normalized.startsWith("JR")) return "JSS";
      if (normalized.startsWith("SSS") || normalized.includes("SENIOR SECONDARY") || normalized.startsWith("SR")) return "SSS";
      return normalized;
    };
    const primarySubjects = selectedSubjects.filter((subject) => normalizeLevel(subject.level) === "Primary");
    const hasPrimaryFormClass = formClasses.some((cls) => normalizeLevel(cls.level) === "Primary");
    if (primarySubjects.length && !hasPrimaryFormClass) {
      return res.status(400).json({ error: "Primary subjects must be assigned with a primary or nursery class." });
    }

    const allClasses = await listClasses();
    const assignments = selectedSubjects.flatMap((subject) => {
      const subjectLevel = normalizeLevel(subject.level);
      return allClasses
        .filter((classRecord) => normalizeLevel(classRecord.level) === subjectLevel)
        .filter((classRecord) => subjectLevel !== "Primary" || formClassIds.includes(classRecord.id))
        .map((classRecord) => ({
          classId: classRecord.id,
          subjectId: subject.id
        }));
    });

    const username = (await generateTeacherUsername()).toLowerCase();
    const temporaryPassword = generateRandomPassword(12);
    const passwordHash = await hashPassword(temporaryPassword);
    const teacherType = formClassIds.length && subjectIds.length
      ? "DUAL_ROLE"
      : formClassIds.length
        ? "FORM_TEACHER"
        : "SUBJECT_TEACHER";

    let userCreated = false;
    try {
      await createUser({
        username,
        email,
        portal: "TEACHER",
        role: Roles.TEACHER,
        displayName,
        passwordHash,
        teacherType,
        formClassId: formClassIds[0] || null
      }, { docId: username });
      userCreated = true;

      await assignFormClasses(username, formClassIds);
      await Promise.all(assignments.map((assignment) => createAssignment({
        teacherUsername: username,
        ...assignment,
        createdAt: new Date().toISOString()
      })));
    } catch (error) {
      if (userCreated) {
        const cleanupResults = await Promise.allSettled([
          deleteAssignmentsByTeacher(username),
          revokeFormTeacherStatus(username),
          deleteUser(username)
        ]);
        cleanupResults.forEach((result) => {
          if (result.status === "rejected") {
            console.error(`Failed to roll back incomplete teacher creation for ${username}:`, result.reason);
          }
        });
      }
      throw error;
    }

    const [teacherDelivery, adminDelivery] = await Promise.allSettled([
      sendTeacherCredentialsEmail({
        teacherEmail: email,
        teacherName: displayName,
        username,
        temporaryPassword
      }),
      sendTeacherCredentialsEmail({
        teacherEmail: config.teacherCredentialsAdminEmail,
        teacherAccountEmail: email,
        teacherName: displayName,
        username,
        temporaryPassword,
        recipientType: "ADMIN_COPY"
      })
    ]);
    const emailSent = teacherDelivery.status === "fulfilled";
    const adminEmailSent = adminDelivery.status === "fulfilled";
    const deliveryErrors = [];
    if (!emailSent) {
      const error = teacherDelivery.reason;
      deliveryErrors.push(`Teacher email failed: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`Failed to email teacher credentials to ${email}:`, error);
    }
    if (!adminEmailSent) {
      const error = adminDelivery.reason;
      deliveryErrors.push(`Admin copy failed: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`Failed to email teacher credentials copy to ${config.teacherCredentialsAdminEmail}:`, error);
    }
    const emailError = deliveryErrors.length
      ? `${deliveryErrors.join(" ")} You can copy the temporary password below or use Resend Credentials to retry.`
      : null;

    await logActivity({
      actor: req.user.username,
      role: Roles.ADMIN,
      action: "Created teacher account",
      details: { username, email, subjectCount: subjectIds.length, formClassIds },
      resourceType: "teacher",
      resourceId: username
    }).catch((error) => console.error("Activity log failed:", error));

    return res.status(201).json({
      success: true,
      message: emailSent && adminEmailSent
        ? `Teacher account created. Login details were emailed to the teacher and an admin copy was sent to ${config.teacherCredentialsAdminEmail}.`
        : "Teacher account created, but one or more credential emails could not be sent.",
      teacher: {
        username,
        displayName,
        email,
        adminEmail: config.teacherCredentialsAdminEmail,
        emailSent,
        adminEmailSent,
        emailError,
        ...(!emailSent || !adminEmailSent ? { temporaryPassword } : {}),
        subjectsAssigned: subjectIds.length,
        formClassIds,
        formClassAssigned: formClassIds.length > 0
      }
    });
  })
);

adminRouter.post(
  "/teachers/:username/resend-credentials",
  asyncHandler(async (req, res) => {
    const { username } = req.params;
    const user = await getUserByUsername(username);
    if (!user) return res.status(404).json({ error: "Teacher not found" });
    if (!user.email) return res.status(400).json({ error: "Teacher has no email address" });

    const password = generateRandomPassword(12);
    const passwordHash = await hashPassword(password);

    // Update user record with new password
    await updateUser(username, { passwordHash });

    const [teacherDelivery, adminDelivery] = await Promise.allSettled([
      sendTeacherCredentialsEmail({
        teacherEmail: user.email,
        teacherName: user.displayName,
        username,
        temporaryPassword: password
      }),
      sendTeacherCredentialsEmail({
        teacherEmail: config.teacherCredentialsAdminEmail,
        teacherAccountEmail: user.email,
        teacherName: user.displayName,
        username,
        temporaryPassword: password,
        recipientType: "ADMIN_COPY"
      })
    ]);
    if (teacherDelivery.status === "fulfilled" && adminDelivery.status === "fulfilled") {
      return res.json({ 
        success: true, 
        message: `New login details sent to ${user.email} and an admin copy sent to ${config.teacherCredentialsAdminEmail}.`
      });
    }

    const deliveryErrors = [];
    if (teacherDelivery.status === "rejected") {
      deliveryErrors.push(`Teacher email failed: ${teacherDelivery.reason instanceof Error ? teacherDelivery.reason.message : String(teacherDelivery.reason)}`);
      console.error(`Failed to resend credentials to ${user.email}:`, teacherDelivery.reason);
    }
    if (adminDelivery.status === "rejected") {
      deliveryErrors.push(`Admin copy failed: ${adminDelivery.reason instanceof Error ? adminDelivery.reason.message : String(adminDelivery.reason)}`);
      console.error(`Failed to send credentials copy to ${config.teacherCredentialsAdminEmail}:`, adminDelivery.reason);
    }
    return res.status(500).json({
      error: `${deliveryErrors.join(" ")} The password was reset; use the temporary password below if needed.`,
      password
    });
  })
);

// ADMIN: Resend a registration invitation to a teacher by username
adminRouter.post(
  "/teachers/:username/resend-registration",
  asyncHandler(async (req, res) => {
    const { username } = req.params;
    const user = await getUserByUsername(username);
    if (!user) return res.status(404).json({ error: "Teacher not found" });
    if (!user.email) return res.status(400).json({ error: "Teacher has no email address" });

    // Find an active, unused registration code for this teacher (by email)
    const { data: codes } = await SafeDatabase.query(
      "registrationCodes",
      [["email", "==", String(user.email).trim().toLowerCase()], ["used", "==", false], ["status", "==", "ACTIVE"]],
      { pageSize: 10 }
    );

    const codeRecord = codes && codes.length > 0 ? codes[0] : null;
    if (!codeRecord) return res.status(404).json({ error: "No active registration code found for this teacher" });

    const link = `${process.env.FRONTEND_ORIGIN || 'https://folushovictory.netlify.app'}/register/teacher?code=${encodeURIComponent(codeRecord.code)}&email=${encodeURIComponent(user.email)}`;

    const emailHtml = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background-color: #5D3FD3; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 20px;">Folusho Victory Schools</h1>
        </div>
        <div style="padding: 32px; color: #1e293b; line-height: 1.6;">
          <h2 style="margin-top: 0; color: #5D3FD3;">Teacher Registration Invitation</h2>
          <p>Hello <strong>${codeRecord.displayName}</strong>,</p>
          <p>You have been invited to join the Folusho Victory Schools teacher portal. Your account has been pre-configured with your subject and class allocations.</p>

          <div style="background-color: #f8fafc; padding: 20px; border-radius: 12px; margin: 24px 0; border-left: 4px solid #5D3FD3;">
            <p style="margin: 0; font-size: 14px; color: #64748b; font-weight: bold; text-transform: uppercase;">Your Registration Code</p>
            <p style="margin: 16px 0 0; font-size: 24px; text-align: center; letter-spacing: 2px;"><strong style="color: #0B6E4F; font-family: monospace;">${codeRecord.code}</strong></p>
            <p style="margin: 12px 0 0; font-size: 12px; color: #94a3b8;">Use this code when creating your account</p>
          </div>

          <div style="text-align: center; margin: 32px 0;">
            <a href="${link}" 
               style="background-color: #D4AF37; color: #000; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
               Create Your Account
            </a>
          </div>

          <p style="font-size: 13px; color: #64748b; margin-top: 24px;">
            <strong>How to register:</strong><br />
            1. Click the button above to visit the registration page<br />
            2. Enter your full name, email, and password<br />
            3. Enter the registration code: <strong style="font-family: monospace;">${codeRecord.code}</strong><br />
            4. Your subjects and class allocation will be automatically applied
          </p>

          ${codeRecord.expiresAt ? `<p style="font-size: 12px; color: #f97316; margin-top: 16px;">⏰ <strong>This code expires on:</strong> ${new Date(codeRecord.expiresAt).toLocaleDateString()}</p>` : ""}

          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 32px 0;" />
          <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-bottom: 0;">© ${new Date().getFullYear()} Folusho Victory Schools. All rights reserved.</p>
        </div>
      </div>
    `;

    try {
      await sendEmail({ to: user.email, subject: "Teacher Registration Invitation - FVS Teacher Portal", html: emailHtml });

      await logActivity({
        actor: req.user.username,
        role: Roles.ADMIN,
        action: "Resent teacher registration code",
        details: { code: codeRecord.code, displayName: codeRecord.displayName, sentTo: user.email },
        resourceType: "registrationCode",
        resourceId: codeRecord.code
      }).catch((error) => console.error("Activity log failed:", error));

      return res.json({ success: true, message: `✅ Registration code resent successfully to ${user.email}` });
    } catch (error) {
      console.error("Failed to resend registration email:", error);
      return res.status(500).json({ error: "Failed to send registration email. Please try again.", details: error.message });
    }
  })
);

adminRouter.put(
  "/teachers/:username",
  asyncHandler(async (req, res) => {
    const { username } = req.params;
    const { displayName, email, formClassId, formClassIds } = req.body || {};
    const normalizedUsername = String(username).toLowerCase().trim();
    
    // Log incoming payload to aid debugging for update failures
    const payload = req.body || {};
    console.log(`[Admin] PUT /teachers/${username} payload:`, JSON.stringify(payload));
    console.log(`[Admin] Updating teacher ${username}. formClassIds: ${JSON.stringify(formClassIds)}`);
    
    try {
      // 1. Update User Record (only metadata fields existing on users)
      console.log(`[Admin] Step 1: Updating user record for ${username}`);
      const updated = await updateUser(username, { 
        ...(displayName ? { displayName: String(displayName) } : {}),
        ...(email ? { email: String(email) } : {})
      });
      console.log(`[Admin] Step 1: updateUser returned for ${username}:`, updated ? 'ok' : 'null');

      // 2. Handle Form Teacher Revocation/Assignment (supports multiple form classes)
      if (formClassIds !== undefined || formClassId !== undefined) {
        const rawFormClassIds = Array.isArray(formClassIds)
          ? formClassIds
          : (formClassId ? [formClassId] : []);
        const nextFormClassIds = [...new Set(rawFormClassIds.map((id) => String(id).trim()).filter(Boolean))];
        console.log(`[Admin] Step 2: Setting form classes for ${username} to [${nextFormClassIds.join(", ")}]`);
        await revokeFormTeacherStatus(username);
        await assignFormClasses(username, nextFormClassIds);
        await updateUser(username, { formClassId: nextFormClassIds[0] || null });
      }

      // 3. Handle Atomic Assignment Replacement
      const { classIds, subjectIds } = req.body || {};
      if (Array.isArray(classIds) && Array.isArray(subjectIds)) {
        console.log(`[Admin] Step 3: Replacing assignments for ${username}. Classes: ${classIds}, Subjects: ${subjectIds.length}`);
        await deleteAssignmentsByTeacher(username);
        const assignmentPromises = [];
        
        // Fetch all subjects to determine their levels
        const subjectDocs = await Promise.all(subjectIds.filter(id => !!id).map(id => getSubjectById(id)));
        const subjectMap = Object.fromEntries(subjectDocs.filter(s => !!s).map(s => [s.id, s]));
        
        // Fetch ALL classes to match levels
        const allClasses = await listClasses();

        const normalizeLevel = (value) => {
          const normalized = String(value || '').trim().toUpperCase();
          if (['PRY', 'NUR', 'PRIMARY'].includes(normalized) || normalized.startsWith('PRE')) return 'Primary';
          if (normalized.startsWith('JSS') || normalized.includes('JUNIOR SECONDARY') || normalized.startsWith('JR')) return 'JSS';
          if (normalized.startsWith('SSS') || normalized.includes('SENIOR SECONDARY') || normalized.startsWith('SR')) return 'SSS';
          return normalized;
        };

        // Logic:
        // - For each subject selected:
        //   - If it's a Primary subject: assign it to all Primary-level classes when no classIds are provided
        //   - If it's a Secondary subject: assign it to all matching classes at that level (JSS/SSS)
        for (const sId of subjectIds) {
          const subject = subjectMap[sId];
          if (!subject) continue;

          const subjectLevel = normalizeLevel(subject.level);
          const isPrimarySubject = subjectLevel === 'Primary';
          
          const targetClasses = allClasses.filter(cls => {
            const levelMatch = normalizeLevel(cls.level) === subjectLevel;
            if (!levelMatch) return false;

            if (isPrimarySubject) {
              return classIds.length === 0 || classIds.includes(cls.id);
            }
            
            // If it's Secondary, assign to all classes at that level (or filter by classIds if provided)
            return classIds.length > 0 ? classIds.includes(cls.id) : true;
          });

          for (const cls of targetClasses) {
            assignmentPromises.push(createAssignment({
              teacherUsername: normalizedUsername,
              classId: cls.id,
              subjectId: sId,
              createdAt: new Date().toISOString()
            }));
          }
        }
        
        if (assignmentPromises.length > 0) {
          console.log(`[Admin] Creating ${assignmentPromises.length} new assignments for ${username}`);
          await Promise.all(assignmentPromises);
        }
      }

      console.log(`[Admin] Successfully updated teacher profile for ${username}`);
      return res.json(updated);
    } catch (error) {
      // Log full error (including stack) for troubleshooting
      console.error(`[Admin] Update failed for teacher ${username}:`, error);
      // Prefer to return a clear message to the caller while avoiding sensitive stack output
      const message = error && error.message ? error.message : "An error occurred. Please try again.";
      return res.status(error.statusCode || 500).json({ 
        error: message
      });
    }
  })
);

adminRouter.delete(
  "/teachers/:username",
  asyncHandler(async (req, res) => {
    const { username } = req.params;
    console.log(`[Admin] Attempting to delete teacher: ${username}`);
    
    try {
      // 1. Revoke form teacher status from any classes
      console.log(`[Admin] Revoking form teacher status for: ${username}`);
      await revokeFormTeacherStatus(username);
      
      // 2. Delete all assignments for this teacher
      console.log(`[Admin] Deleting assignments for: ${username}`);
      await deleteAssignmentsByTeacher(username);
      
      // 3. Delete the user record
      console.log(`[Admin] Deleting user record for: ${username}`);
      const result = await deleteUser(username);
      
      console.log(`[Admin] Successfully processed deletion for: ${username}`);
      return res.json({ 
        success: true, 
        message: result.message || `✅ Staff account ${username} and associated data deleted.` 
      });
    } catch (error) {
      console.error(`[Admin] Deletion failed for ${username}:`, error.message);
      return res.status(error.statusCode || 500).json({ 
        error: error.message || "Internal server error during deletion" 
      });
    }
  })
);

adminRouter.get(
  "/teachers",
  asyncHandler(async (req, res) => {
    const { data: teachersSnap } = await SafeDatabase.query("users", [["role", "==", Roles.TEACHER]], { pageSize: 1000 });
    
    const teachers = await Promise.all(teachersSnap.map(async (u) => {
      const username = u.username;
      
      // Fetch assignments
      const { data: assignDocs } = await SafeDatabase.query("assignments", [["teacherUsername", "==", username]], { pageSize: 1000 });
      const assignedSubjectIds = [...new Set(assignDocs.map(doc => doc.subjectId))];
      const selectedClassIds = [...new Set(assignDocs.map(doc => doc.classId))];
      
      // Fetch form classes (a teacher may be form teacher for multiple classes)
      const { data: classDocs } = await SafeDatabase.query("classes", [["formTeacherUsername", "==", username]], { pageSize: 1000 });
      const formClassIds = classDocs.map((doc) => doc.id);
      const formClassId = formClassIds[0] || "";
      
      return { 
        username, 
        displayName: u.displayName || "", 
        email: u.email || "",
        assignedSubjectIds,
        selectedClassIds,
        formClassId,
        formClassIds
      };
    }));

    // Sort in memory
    teachers.sort((a, b) => a.username.localeCompare(b.username));
    return res.json({ teachers });
  })
);

// ==========================================
// TEACHER REGISTRATION CODES
// ==========================================

adminRouter.post(
  "/registration-codes",
  asyncHandler(async (req, res) => {
    const { displayName, email, subjectIds, formClassId, expiryDays } = req.body || {};
    
    const normalizedDisplayName = typeof displayName === "string" ? displayName.trim() : "";
    if (!normalizedDisplayName) {
      return res.status(400).json({ error: "Missing displayName" });
    }
    const normalizedEmail = validateEmail(email, true);
    const { data: existingUsers } = await SafeDatabase.query(
      "users",
      [["email", "==", normalizedEmail]],
      { pageSize: 1 }
    );
    if (existingUsers.length) {
      return res.status(409).json({ error: "A teacher account already exists with this email address." });
    }
    if (subjectIds !== undefined && !Array.isArray(subjectIds)) {
      return res.status(400).json({ error: "subjectIds must be an array" });
    }
    const normalizedSubjectIds = [...new Set((subjectIds || []).map((id) => String(id).trim()).filter(Boolean))];
    const normalizedFormClassId = formClassId ? String(formClassId).trim() : null;
    if (!normalizedFormClassId && normalizedSubjectIds.length === 0) {
      return res.status(400).json({ error: "Assign a form class or at least one subject before sending an invitation." });
    }
    if (normalizedFormClassId && !(await getClassById(normalizedFormClassId))) {
      return res.status(400).json({ error: "The selected form class was not found." });
    }
    const selectedSubjects = await Promise.all(normalizedSubjectIds.map((id) => getSubjectById(id)));
    if (selectedSubjects.some((subject) => !subject)) {
      return res.status(400).json({ error: "One or more selected subjects were not found." });
    }
    const hasPrimarySubject = selectedSubjects.some((subject) => {
      const level = String(subject.level || "").trim().toUpperCase();
      return ["PRY", "NUR", "PRIMARY"].includes(level) || level.startsWith("PRE");
    });
    if (hasPrimarySubject && !normalizedFormClassId) {
      return res.status(400).json({ error: "Assign a primary form class when including primary subjects." });
    }
    if (hasPrimarySubject) {
      const assignedClass = await getClassById(normalizedFormClassId);
      const level = String(assignedClass.level || "").trim().toUpperCase();
      if (!(["PRY", "NUR", "PRIMARY"].includes(level) || level.startsWith("PRE"))) {
        return res.status(400).json({ error: "Primary subjects must be paired with a primary or nursery class." });
      }
    }

    // Generate an unguessable code for the email-bound invitation.
    const code = await generateSimpleRegistrationCode();
    
    // Calculate expiry date
    let expiresAt = null;
    if (expiryDays && expiryDays > 0) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + expiryDays);
      expiresAt = expiresAt.toISOString();
    }

    // Create code record with subject and form class allocations
    const codeRecord = await createRegistrationCode({
      code,
      displayName: normalizedDisplayName,
      email: normalizedEmail,
      subjectIds: normalizedSubjectIds,
      formClassId: normalizedFormClassId,
      expiresAt
    });

    let emailSent = false;
    let emailError = null;
    if (codeRecord.email) {
      try {
        await sendTeacherRegistrationInvitationEmail({
          teacherEmail: codeRecord.email,
          teacherName: codeRecord.displayName,
          registrationCode: codeRecord.code,
          subjectCount: (codeRecord.subjectIds || []).length,
          hasFormClass: !!codeRecord.formClassId,
          expiresAt: codeRecord.expiresAt
        });
        emailSent = true;
      } catch (error) {
        emailSent = false;
        emailError = "The invitation email could not be sent. Share the code manually or retry sending it.";
        console.error(`Failed to email registration code ${codeRecord.code}:`, error);
      }
    }

    // Log activity
    await logActivity({
      actor: req.user.username,
      role: Roles.ADMIN,
      action: "Generated teacher registration code",
      details: { 
        code,
        displayName,
        subjectCount: normalizedSubjectIds.length,
        hasFormClass: !!normalizedFormClassId,
        expiryDays
      },
      resourceType: "registrationCode",
      resourceId: code
    }).catch((error) => console.error("Activity log failed:", error));

    return res.status(201).json({
      success: true,
      message: "✅ Registration code generated successfully",
      code: {
        code,
        displayName,
        email: normalizedEmail,
        subjectsCount: normalizedSubjectIds.length,
        formClassAssigned: !!normalizedFormClassId,
        expiresAt,
        createdAt: new Date().toISOString(),
        status: "ACTIVE",
        emailSent,
        emailError
      }
    });
  })
);

adminRouter.get(
  "/registration-codes",
  asyncHandler(async (req, res) => {
    const { status, used } = req.query;
    
    const filters = {};
    if (status) filters.status = String(status).toUpperCase();
    if (used !== undefined) filters.used = used === "true";

    const codes = await listRegistrationCodes(filters);
    
    return res.json({
      total: codes.length,
      codes: codes.map(c => ({
        code: c.code,
        displayName: c.displayName,
        email: c.email,
        subjectsCount: (c.subjectIds || []).length,
        formClassAssigned: !!c.formClassId,
        status: c.status,
        used: c.used,
        usedBy: c.usedBy || null,
        usedAt: c.usedAt || null,
        createdAt: c.createdAt,
        expiresAt: c.expiresAt
      }))
    });
  })
);

adminRouter.get(
  "/registration-codes/:code",
  asyncHandler(async (req, res) => {
    const { code } = req.params;
    const codeRecord = await getRegistrationCodeByCode(code);
    
    if (!codeRecord) {
      return res.status(404).json({ error: "Registration code not found" });
    }

    return res.json({
      code: codeRecord.code,
      displayName: codeRecord.displayName,
      email: codeRecord.email,
      subjectIds: codeRecord.subjectIds || [],
      formClassId: codeRecord.formClassId,
      status: codeRecord.status,
      used: codeRecord.used,
      usedBy: codeRecord.usedBy || null,
      usedAt: codeRecord.usedAt || null,
      createdAt: codeRecord.createdAt,
      expiresAt: codeRecord.expiresAt
    });
  })
);

adminRouter.delete(
  "/registration-codes/:code",
  asyncHandler(async (req, res) => {
    const { code } = req.params;
    
    const codeRecord = await getRegistrationCodeByCode(code);
    if (!codeRecord) {
      return res.status(404).json({ error: "Registration code not found" });
    }

    if (codeRecord.used) {
      return res.status(400).json({ error: "Cannot revoke a code that has already been used" });
    }

    await revokeRegistrationCode(code);

    // Log activity
    await logActivity({
      actor: req.user.username,
      role: Roles.ADMIN,
      action: "Revoked teacher registration code",
      details: { code, displayName: codeRecord.displayName },
      resourceType: "registrationCode",
      resourceId: code
    }).catch((error) => console.error("Activity log failed:", error));

    return res.json({ 
      success: true, 
      message: `✅ Registration code ${code} has been revoked` 
    });
  })
);

adminRouter.post(
  "/registration-codes/:code/send",
  asyncHandler(async (req, res) => {
    const { code } = req.params;
    const { recipientEmail } = req.body || {};

    const codeRecord = await getRegistrationCodeByCode(code);
    if (!codeRecord) {
      return res.status(404).json({ error: "Registration code not found" });
    }

    if (codeRecord.used) {
      return res.status(400).json({ error: "Code has already been used" });
    }

    const targetEmail = validateEmail(recipientEmail || codeRecord.email, true);
    if (targetEmail !== (codeRecord.email || "").toLowerCase()) {
      await SafeDatabase.updateWithValidation(
        "registrationCodes",
        codeRecord.code,
        { email: targetEmail },
        "registrationCode"
      );
    }

    try {
      await sendTeacherRegistrationInvitationEmail({
        teacherEmail: targetEmail,
        teacherName: codeRecord.displayName,
        registrationCode: codeRecord.code,
        subjectCount: (codeRecord.subjectIds || []).length,
        hasFormClass: !!codeRecord.formClassId,
        expiresAt: codeRecord.expiresAt
      });

      // Log activity
      await logActivity({
        actor: req.user.username,
        role: Roles.ADMIN,
        action: "Sent teacher registration code",
        details: { code, displayName: codeRecord.displayName, sentTo: targetEmail },
        resourceType: "registrationCode",
        resourceId: code
      }).catch((error) => console.error("Activity log failed:", error));

      return res.json({
        success: true,
        message: `✅ Registration code sent successfully to ${targetEmail}`
      });
    } catch (error) {
      console.error("Failed to send registration code email:", error);
      return res.status(500).json({
        error: "Failed to send email. Please try again.",
        details: error.message
      });
    }
  })
);

adminRouter.post(
  "/students",
  asyncHandler(async (req, res) => {
    const payload = validateStudentPayload(req.body || {});
    const parentUsername = await generateParentUsername();
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let parentPassword = "";
    for (let i = 0; i < 8; i++) {
      parentPassword += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const parentPasswordHash = await hashPassword(parentPassword);
    const studentPin = generateStudentPin();
    const studentPinHash = await hashPassword(studentPin);
    const studentDisplayName = `${payload.firstName} ${payload.lastName}`.slice(0, 100);
    const studentId = await generateStudentId();

    await createStudentWithParent({
      student: {
        studentId,
        firstName: payload.firstName,
        lastName: payload.lastName,
        gender: payload.gender,
        classId: payload.classId,
        parentName: payload.parentName || "Parent/Guardian",
        parentEmail: payload.parentEmail,
        stream: payload.stream,
        subjectIds: payload.subjectIds || [],
        createdBy: req.user.username
      },
      parentUser: {
        username: parentUsername,
        email: payload.parentEmail,
        portal: "PARENT",
        role: Roles.PARENT,
        displayName: payload.parentName || `Parent of ${payload.firstName} ${payload.lastName}`.trim(),
        passwordHash: parentPasswordHash,
        studentId
      },
      studentUser: {
        username: studentId,
        portal: "STUDENT",
        role: Roles.STUDENT,
        displayName: studentDisplayName,
        passwordHash: studentPinHash,
        studentId
      }
    });

    await logActivity({
      actor: req.user.username,
      role: Roles.ADMIN,
      action: "Enrolled student and created student PIN",
      details: { studentId, classId: payload.classId },
      resourceType: "student",
      resourceId: studentId
    }).catch((error) => console.error("Activity log failed:", error));

    let credentialEmailSent = false;
    try {
      const cls = await getClassById(payload.classId);
      await sendStudentCredentialsEmail({
        to: config.studentCredentialsAdminEmail,
        students: [{
          name: studentDisplayName,
          studentId,
          pin: studentPin,
          classLabel: cls?.name || cls?.className || payload.classId
        }],
        subject: `FVS: New student enrolled - ${studentDisplayName} (${studentId})`
      });
      credentialEmailSent = true;
    } catch (error) {
      console.error("Failed to email new student PIN:", error);
    }

    return res.status(201).json({ studentId, studentPin, parentUsername, parentPassword, credentialEmailSent });
  })
);

adminRouter.post(
  "/students/:studentId/reset-pin",
  asyncHandler(async (req, res) => {
    const studentId = String(req.params.studentId || "").trim().toLowerCase();
    const student = await getStudentById(studentId);
    if (!student) return res.status(404).json({ error: "Student not found." });

    const pin = generateStudentPin();
    const passwordHash = await hashPassword(pin);
    const username = String(student.studentId).toLowerCase();
    const existingUser = await getUserByUsername(username);
    if (existingUser && existingUser.role !== Roles.STUDENT) {
      return res.status(409).json({ error: "The admission number is already used by a non-student account." });
    }

    if (existingUser) {
      await updateUser(username, {
        passwordHash,
        studentId: student.studentId,
        displayName: `${student.firstName} ${student.lastName}`.slice(0, 100),
        portal: "STUDENT"
      });
    } else {
      await createUser({
        username,
        portal: "STUDENT",
        role: Roles.STUDENT,
        displayName: `${student.firstName} ${student.lastName}`.slice(0, 100),
        passwordHash,
        studentId: student.studentId
      }, { docId: username });
    }

    await logActivity({
      actor: req.user.username,
      role: Roles.ADMIN,
      action: "Reset student PIN",
      details: { studentId: student.studentId },
      resourceType: "student",
      resourceId: student.studentId
    }).catch((error) => console.error("Activity log failed:", error));

    return res.json({ success: true, studentId: student.studentId, pin });
  })
);

// ---------------------------------------------------------------
// Bulk student PIN generation.
// Regenerating PINs for 500+ students (bcrypt hashing + DB writes)
// takes several minutes, so the request returns immediately and the
// work continues in the background. Progress is exposed via the
// status endpoint below and the list is emailed when it finishes.
// ---------------------------------------------------------------
const PIN_JOB_IDLE = {
  state: "idle",
  total: 0,
  processed: 0,
  count: 0,
  failureCount: 0,
  failures: [],
  emailSent: false,
  emailedTo: null,
  startedAt: null,
  finishedAt: null,
  error: null
};

let pinBulkJob = { ...PIN_JOB_IDLE };
let pinBulkRunning = false;

async function runBulkPinJob(actor) {
  try {
    const [allStudents, classes, studentUsers] = await Promise.all([
      queryAllDocuments("students"),
      listClasses(),
      queryAllDocuments("users", [["role", "==", Roles.STUDENT]])
    ]);

    const usersByName = new Map();
    for (const user of studentUsers) {
      if (user?.username) usersByName.set(String(user.username).toLowerCase(), user);
    }

    const classLabelFor = (classId) => {
      const cls = classes.find((c) => String(c.id) === String(classId));
      return cls?.name || cls?.className || classId || "";
    };

    pinBulkJob.total = allStudents.length;
    pinBulkJob.processed = 0;

    const generated = [];
    const failures = [];
    const CONCURRENCY = 12;
    let cursor = 0;

    const worker = async () => {
      while (cursor < allStudents.length) {
        const student = allStudents[cursor++];
        const studentId = String(student?.studentId || student?.id || "").trim().toLowerCase();
        if (!studentId) {
          pinBulkJob.processed += 1;
          continue;
        }
        try {
          const pin = generateStudentPin();
          const passwordHash = await hashPassword(pin);
          const displayName = `${student.firstName || ""} ${student.lastName || ""}`.trim().slice(0, 100);
          const existingUser = usersByName.get(studentId);

          if (existingUser) {
            await updateUser(studentId, { passwordHash, studentId, displayName, portal: "STUDENT" });
          } else {
            await createUser({
              username: studentId,
              portal: "STUDENT",
              role: Roles.STUDENT,
              displayName,
              passwordHash,
              studentId
            }, { docId: studentId });
          }

          generated.push({
            name: displayName,
            studentId,
            pin,
            classId: student.classId || null,
            classLabel: classLabelFor(student.classId)
          });
        } catch (error) {
          failures.push({ studentId, reason: error?.message || String(error) });
        } finally {
          pinBulkJob.processed += 1;
        }
      }
    };

    const workerCount = Math.max(1, Math.min(CONCURRENCY, allStudents.length));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    generated.sort((a, b) => a.studentId.localeCompare(b.studentId));
    pinBulkJob.count = generated.length;
    pinBulkJob.failureCount = failures.length;
    pinBulkJob.failures = failures;
    pinBulkJob.emailedTo = config.studentCredentialsAdminEmail;

    if (generated.length > 0) {
      try {
        const groupsByClass = new Map();
        for (const student of generated) {
          const key = String(student.classId || "unassigned");
          if (!groupsByClass.has(key)) {
            groupsByClass.set(key, {
              classLabel: student.classLabel || "Unassigned",
              students: []
            });
          }
          groupsByClass.get(key).students.push({
            name: student.name,
            studentId: student.studentId,
            pin: student.pin
          });
        }

        // Keep classes in the school's own class order, then any leftovers.
        const orderedGroups = [];
        for (const cls of classes) {
          const group = groupsByClass.get(String(cls.id));
          if (group) {
            orderedGroups.push(group);
            groupsByClass.delete(String(cls.id));
          }
        }
        for (const group of groupsByClass.values()) orderedGroups.push(group);

        for (const group of orderedGroups) {
          group.students.sort((a, b) => a.studentId.localeCompare(b.studentId));
        }

        const pdfBuffer = await buildStudentPinsPdf(orderedGroups);

        await sendStudentCredentialsEmail({
          to: config.studentCredentialsAdminEmail,
          students: generated,
          subject: `FVS: Student PINs for all students (${generated.length})`,
          attachments: [{
            filename: `student-pins-${new Date().toISOString().slice(0, 10)}.pdf`,
            content: pdfBuffer.toString("base64")
          }]
        });
        pinBulkJob.emailSent = true;
      } catch (error) {
        console.error("Failed to email all student PINs:", error);
      }
    }

    await logActivity({
      actor,
      role: Roles.ADMIN,
      action: "Generated PINs for all students",
      details: {
        count: generated.length,
        failureCount: failures.length,
        emailedTo: config.studentCredentialsAdminEmail,
        emailSent: pinBulkJob.emailSent
      },
      resourceType: "student"
    }).catch((error) => console.error("Activity log failed:", error));

    pinBulkJob.state = "completed";
    pinBulkJob.finishedAt = new Date().toISOString();
  } catch (error) {
    console.error("Bulk student PIN job failed:", error);
    pinBulkJob.state = "failed";
    pinBulkJob.error = error?.message || String(error);
    pinBulkJob.finishedAt = new Date().toISOString();
  } finally {
    pinBulkRunning = false;
  }
}

adminRouter.get(
  "/students/reset-all-pins/status",
  asyncHandler(async (req, res) => {
    return res.json({ success: true, ...pinBulkJob });
  })
);

adminRouter.post(
  "/students/reset-all-pins",
  asyncHandler(async (req, res) => {
    if (pinBulkRunning) {
      return res.status(409).json({
        error: "A PIN generation job is already running.",
        ...pinBulkJob
      });
    }

    pinBulkRunning = true;
    pinBulkJob = {
      ...PIN_JOB_IDLE,
      state: "running",
      failures: [],
      emailedTo: config.studentCredentialsAdminEmail,
      startedAt: new Date().toISOString()
    };

    runBulkPinJob(req.user.username);

    return res.status(202).json({
      success: true,
      started: true,
      state: pinBulkJob.state,
      startedAt: pinBulkJob.startedAt,
      emailedTo: pinBulkJob.emailedTo
    });
  })
);

adminRouter.put(
  "/students/:studentId",
  asyncHandler(async (req, res) => {
    const studentId = String(req.params.studentId || "").toLowerCase().trim();
    const patch = validateStudentUpdatePayload(req.body || {});
    const updated = await updateStudent(studentId, patch);
    return res.json(updated);
  })
);

adminRouter.delete(
  "/students/:studentId",
  asyncHandler(async (req, res) => {
    const studentId = String(req.params.studentId || "").toLowerCase().trim();
    // Find parent user to delete as well
    const { data: parents } = await SafeDatabase.query(
      "users",
      [
        ["role", "==", Roles.PARENT],
        ["studentId", "==", studentId]
      ],
      { pageSize: 10 }
    );
    
    for (const parent of parents) {
      await deleteUser(parent.username);
    }

    const studentUser = await getUserByUsername(studentId);
    if (studentUser?.role === Roles.STUDENT) await deleteUser(studentUser.username);
    await deleteStudent(studentId);
    return res.json({ success: true });
  })
);

adminRouter.post(
  "/students/promote",
  asyncHandler(async (req, res) => {
    const { data: classes } = await SafeDatabase.query("classes", [], { pageSize: 1000 });
    const { data: students } = await SafeDatabase.query("students", [], { pageSize: 1000 });
    const schoolSettings = await getSchoolSettings().catch(() => ({}));
    const currentSession = String(schoolSettings?.currentSession || "").trim();

    function getCoreGrade(name) {
      const upper = String(name || "").trim().toUpperCase();
      if (!upper) return "";

      if (/\b(PRE-?NURSERY|PLAYGROUP|PRE\s*NURSERY)\b/i.test(upper)) return "PRE-NURSERY";
      if (/\b(NURSERY\s*1|NUR\s*1)\b/i.test(upper)) return "NURSERY 1";
      if (/\b(NURSERY\s*2|NUR\s*2)\b/i.test(upper)) return "NURSERY 2";
      if (/\b(PRIMARY\s*1|PRY\s*1)\b/i.test(upper)) return "PRIMARY 1";
      if (/\b(PRIMARY\s*2|PRY\s*2)\b/i.test(upper)) return "PRIMARY 2";
      if (/\b(PRIMARY\s*3|PRY\s*3)\b/i.test(upper)) return "PRIMARY 3";
      if (/\b(PRIMARY\s*4|PRY\s*4)\b/i.test(upper)) return "PRIMARY 4";
      if (/\b(PRIMARY\s*5|PRY\s*5)\b/i.test(upper)) return "PRIMARY 5";
      if (/\b(PRIMARY\s*6|PRY\s*6)\b/i.test(upper)) return "PRIMARY 6";
      if (/\b(JSS\s*1|JS\s*1)\b/i.test(upper)) return "JSS 1";
      if (/\b(JSS\s*2|JS\s*2)\b/i.test(upper)) return "JSS 2";
      if (/\b(JSS\s*3|JS\s*3)\b/i.test(upper)) return "JSS 3";
      if (/\b(SSS\s*1|SS\s*1)\b/i.test(upper)) return "SSS 1";
      if (/\b(SSS\s*2|SS\s*2)\b/i.test(upper)) return "SSS 2";
      if (/\b(SSS\s*3|SS\s*3)\b/i.test(upper)) return "SSS 3";
      return upper;
    }

    // A class name may carry a section/stream letter (e.g. "JSS 1A", "JSS 1 B").
    // getCoreGrade() only recognises the grade, so peel the trailing letter off
    // first, then classify the grade. This lets split classes promote to their
    // own counterpart ("JSS 1A" -> "JSS 2A") instead of being ignored.
    function parseGrade(name) {
      const upper = String(name || "").trim().toUpperCase().replace(/\s+/g, " ");
      if (!upper) return { core: "", suffix: "" };
      const match = upper.match(/^(.*\d)\s*([A-Z])$/);
      const base = match ? match[1] : upper;
      const suffix = match ? match[2] : "";
      return { core: getCoreGrade(base), suffix };
    }

    const gradeKey = (name) => {
      const { core, suffix } = parseGrade(name);
      return suffix ? `${core} ${suffix}` : core;
    };

    const promotionMapByName = {
      "PRE-NURSERY": "NURSERY 1",
      "NURSERY 1": "NURSERY 2",
      "NURSERY 2": "PRIMARY 1",
      "PRIMARY 1": "PRIMARY 2",
      "PRIMARY 2": "PRIMARY 3",
      "PRIMARY 3": "PRIMARY 4",
      "PRIMARY 4": "PRIMARY 5",
      "PRIMARY 5": "JSS 1",
      "PRIMARY 6": "JSS 1",
      "JSS 1": "JSS 2",
      "JSS 2": "JSS 3",
      "JSS 3": "SSS 1",
      "SSS 1": "SSS 2",
      "SSS 2": "SSS 3"
    };

    // Map each class by its grade *including* its section letter, so "JSS 1A"
    // and "JSS 1B" are kept as separate promotion targets and don't collide.
    const classesByGrade = {};
    classes.forEach(c => {
      const key = gradeKey(c.name);
      if (key) classesByGrade[key] = c;
    });

    const nextClassIdMap = {};
    classes.forEach(c => {
      const { core, suffix } = parseGrade(c.name);
      const nextCore = promotionMapByName[core];
      if (!nextCore) return;

      // Prefer the matching section (JSS 1A -> JSS 2A), then the unsectioned
      // next class (JSS 1A -> JSS 2), then a unique class of that grade.
      let target = null;
      if (suffix) target = classesByGrade[`${nextCore} ${suffix}`] || null;
      if (!target) target = classesByGrade[nextCore] || null;
      if (!target) {
        const candidates = classes.filter(x => parseGrade(x.name).core === nextCore);
        if (candidates.length === 1) target = candidates[0];
      }

      if (target && target.id !== c.id) {
        nextClassIdMap[c.id] = target.id;
      }
    });

    const operations = [];
    for (const s of students) {
      const currentClassId = s.classId;
      const nextClassId = nextClassIdMap[currentClassId];
      if (nextClassId && nextClassId !== currentClassId) {
        operations.push({
          type: "update",
          collectionName: "students",
          docId: String(s.studentId || s.id).toLowerCase().trim(),
          data: {
            classId: nextClassId
          }
        });
      }
    }

    const CHUNK_SIZE = 50;
    for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
      const chunk = operations.slice(i, i + CHUNK_SIZE);
      await SafeDatabase.batchWrite(chunk);
    }

    return res.json({ success: true, count: operations.length });
  })
);

// GET scores for a specific student
adminRouter.get(
  "/students/:studentId/scores",
  asyncHandler(async (req, res) => {
    const { studentId } = req.params;
    const { session, term } = req.query;
    
    if (!session || !term) {
      return res.status(400).json({ error: "Missing session or term query parameter" });
    }

    const scores = await listScoresForStudent({ 
      session: String(session), 
      term: String(term), 
      studentId: String(studentId) 
    });
    
    return res.json({ scores });
  })
);

// POST/UPSERT scores for a student
adminRouter.post(
  "/students/:studentId/scores",
  asyncHandler(async (req, res) => {
    const { studentId } = req.params;
    const { session, term, classId, scores } = req.body || {};
    
    if (!session || !term || !classId || !Array.isArray(scores)) {
      return res.status(400).json({ error: "Missing required fields: session, term, classId, scores" });
    }

    // Upsert all scores for this student
    const enteredBy = req.user?.username || "admin";
    
    for (const score of scores) {
      const { subjectId, ca1, ca2, exam } = score;
      if (!subjectId) continue;

      const c1 = Number(ca1 || 0);
      const c2 = Number(ca2 || 0);
      const e = Number(exam || 0);
      if (c1 > 20 || c2 > 20) return res.status(400).json({ error: "CA score cannot exceed 20" });
      if (e > 60) return res.status(400).json({ error: "Exam score cannot exceed 60" });
      
      await upsertNumericScore({
        session: String(session),
        term: String(term),
        classId: String(classId),
        studentId: String(studentId),
        subjectId: String(subjectId),
        ca1: c1,
        ca2: c2,
        exam: e,
        enteredBy
      });
    }

    return res.json({ 
      success: true, 
      message: `Scores saved for ${scores.length} subject(s)` 
    });
  })
);

adminRouter.get(
  "/students",
  asyncHandler(async (req, res) => {
    const { classId } = req.query;
    const constraints = classId ? [["classId", "==", String(classId)]] : [];
    const { data: students } = await SafeDatabase.query("students", constraints, { pageSize: 1000 });
    
    // Sort by studentId (admission number)
    students.sort((a, b) => String(a.studentId || "").localeCompare(String(b.studentId || ""), undefined, { numeric: true }));
    return res.json({ students });
  })
);

adminRouter.post(
  "/classes",
  asyncHandler(async (req, res) => {
    const { name, level, track, assessmentType, formTeacherUsername } = req.body || {};
    if (!name || !level) return res.status(400).json({ error: "Missing fields" });

    const derivedAssessmentType =
      assessmentType || (String(level).toLowerCase().includes("nursery") ? "TRAIT" : "NUMERIC");

    const created = await createClass({
      name: String(name),
      level: String(level),
      track: track ? String(track) : null,
      assessmentType: String(derivedAssessmentType),
      formTeacherUsername: formTeacherUsername || null,
      subjectIds: []
    });

    return res.status(201).json(created);
  })
);

adminRouter.get(
  "/classes",
  asyncHandler(async (req, res) => {
    // ADMIN: Returns ALL classes regardless of teacher assignment
    // Also include student counts so the admin UI can show accurate numbers
    const classes = await listClasses();
    const enriched = await Promise.all(
      classes.map(async (c) => {
        const studentCount = await countStudentsByClass(c.id);
        return { ...c, studentCount };
      })
    );
    return res.json({ classes: enriched });
  })
);

adminRouter.get(
  "/classes/:classId",
  asyncHandler(async (req, res) => {
    // ADMIN: Get full class details including students - accessible regardless of form teacher assignment
    const { classId } = req.params;
    const [cls, students] = await Promise.all([
      getClassById(classId),
      listStudentsByClass(classId)
    ]);
    
    if (!cls) return res.status(404).json({ error: "Class not found" });
    
    return res.json({
      class: cls,
      students: students || []
    });
  })
);

adminRouter.get(
  "/classes/:classId/students",
  asyncHandler(async (req, res) => {
    // ADMIN: Get students in any class - no teacher assignment required
    const { classId } = req.params;
    const students = await listStudentsByClass(classId);
    return res.json({ students });
  })
);

adminRouter.put(
  "/classes/:classId/subjects",
  asyncHandler(async (req, res) => {
    // ADMIN: Configure subjects for any class - no teacher assignment required
    const { classId } = req.params;
    const { subjectIds, formTeacherUsername } = req.body || {};
    const updated = await updateClass(classId, { 
      ...(Array.isArray(subjectIds) ? { subjectIds } : {}),
      formTeacherUsername: formTeacherUsername || null
    });
    return res.json(updated);
  })
);

adminRouter.put(
  "/classes/:classId",
  asyncHandler(async (req, res) => {
    // ADMIN: Update any class properties - no teacher assignment required
    const { classId } = req.params;
    const { name, level, track, assessmentType, formTeacherUsername } = req.body || {};
    const updated = await updateClass(classId, {
      ...(name ? { name: String(name) } : {}),
      ...(level ? { level: String(level) } : {}),
      ...(track !== undefined ? { track: track ? String(track) : null } : {}),
      ...(assessmentType ? { assessmentType: String(assessmentType) } : {}),
      ...(formTeacherUsername !== undefined ? { formTeacherUsername: formTeacherUsername || null } : {})
    });
    return res.json(updated);
  })
);

adminRouter.post(
  "/classes/:classId/split",
  asyncHandler(async (req, res) => {
    // ADMIN: Split a class into two (e.g. "JSS 1" -> "JSS 1A" + "JSS 1B").
    //
    // The one hard requirement is that NO SCORE IS LOST. A score is tied to its
    // class both by its document id and by the stored classId field, so moving a
    // student to the new class without also moving their marks would make those
    // marks disappear from the new class's broadsheet. We therefore migrate the
    // scores too (copy-first, delete-after) via migrateScoresToClass.
    const { classId } = req.params;
    const { sourceName, newClassName, studentIds } = req.body || {};

    const sourceClass = await getClassById(classId);
    if (!sourceClass) return res.status(404).json({ error: "Class not found" });

    const trimmedNewName = String(newClassName || "").trim();
    if (!trimmedNewName) return res.status(400).json({ error: "New class name is required" });

    const allClasses = await listClasses();
    const nameTaken = allClasses.some(
      (c) => c.id !== classId && String(c.name || "").trim().toLowerCase() === trimmedNewName.toLowerCase()
    );
    if (nameTaken) {
      return res.status(409).json({ error: `A class named "${trimmedNewName}" already exists` });
    }

    // Only students who currently belong to the source class may be moved.
    const sourceStudents = await listStudentsByClass(classId);
    const sourceStudentIds = new Set(sourceStudents.map((s) => String(s.studentId || "").trim().toLowerCase()));
    const requestedIds = [
      ...new Set((Array.isArray(studentIds) ? studentIds : []).map((id) => String(id || "").trim()).filter(Boolean))
    ];
    const movableIds = requestedIds.filter((id) => sourceStudentIds.has(id.toLowerCase()));
    const skipped = requestedIds.length - movableIds.length;

    // withErrorHandling() rewrites DB errors into a generic "An error occurred",
    // which surfaces as a bare 500 in the UI. Tag each step instead so the admin
    // sees exactly what failed.
    const stepError = (step, err) => {
      const detail = err?.originalError?.message || err?.message || String(err);
      console.error(`[split] ${step}:`, err);
      const e = new Error(`${step} — ${detail}`);
      e.statusCode = 400;
      return e;
    };

    // 1) Create the sibling class, mirroring the source configuration.
    let newClassId;
    try {
      const derivedAssessmentType =
        sourceClass.assessmentType ||
        (String(sourceClass.level || "").toLowerCase().includes("nursery") ? "TRAIT" : "NUMERIC");
      const newClass = await createClass({
        name: trimmedNewName,
        level: sourceClass.level,
        track: sourceClass.track || null,
        assessmentType: derivedAssessmentType,
        formTeacherUsername: null,
        subjectIds: Array.isArray(sourceClass.subjectIds) ? [...sourceClass.subjectIds] : []
      });
      newClassId = newClass.id || newClass._id;
      if (!newClassId) throw new Error("created class has no id");
    } catch (err) {
      throw stepError("Could not create the new class", err);
    }

    // 2) Carry the students' scores across BEFORE touching the roster, so the
    //    no-loss guarantee holds even if a later step fails. Copy-first/delete-
    //    after means a failure here cannot destroy a mark.
    let migrated = 0;
    try {
      ({ migrated } = await migrateScoresToClass({
        studentIds: movableIds,
        fromClassId: classId,
        toClassId: newClassId
      }));
    } catch (err) {
      throw stepError("Could not move the students' existing scores (no scores were changed)", err);
    }

    // 3) Move the students into the new class.
    try {
      const studentOps = movableIds.map((studentId) => ({
        type: "update",
        collectionName: "students",
        docId: studentId.toLowerCase(),
        data: { classId: newClassId }
      }));
      for (let i = 0; i < studentOps.length; i += 50) {
        await SafeDatabase.batchWrite(studentOps.slice(i, i + 50));
      }
    } catch (err) {
      throw stepError("Could not move the selected students into the new class", err);
    }

    // 4) BEST EFFORT: duplicate the subject-teacher assignments so the new class
    //    stays staffed. A stale assignment (e.g. one pointing at a deleted
    //    teacher) must never abort a split that has already moved the students,
    //    so failures are logged but swallowed.
    let copiedAssignments = 0;
    try {
      const sourceAssignments = await listAssignmentsByClass(classId);
      const seenTriplets = new Set();
      for (const a of sourceAssignments) {
        const key = `${String(a.teacherUsername || "").toLowerCase()}|${a.subjectId}`;
        if (seenTriplets.has(key)) continue;
        seenTriplets.add(key);
        await createAssignment({
          teacherUsername: a.teacherUsername,
          classId: newClassId,
          subjectId: a.subjectId
        });
        copiedAssignments++;
      }
    } catch (err) {
      console.error("[split] subject-teacher copy skipped:", err?.originalError?.message || err?.message || err);
    }

    // 5) BEST EFFORT: rename the source class (e.g. "JSS 1" -> "JSS 1A").
    const trimmedSourceName = String(sourceName || "").trim();
    let renamed = false;
    if (trimmedSourceName && trimmedSourceName.toLowerCase() !== String(sourceClass.name || "").trim().toLowerCase()) {
      const renameTaken = allClasses.some(
        (c) => c.id !== classId && String(c.name || "").trim().toLowerCase() === trimmedSourceName.toLowerCase()
      );
      if (!renameTaken) {
        try {
          await updateClass(classId, { name: trimmedSourceName });
          renamed = true;
        } catch (err) {
          console.error("[split] source rename skipped:", err?.originalError?.message || err?.message || err);
        }
      }
    }

    return res.json({
      success: true,
      sourceClass: { id: classId, name: renamed ? trimmedSourceName : sourceClass.name },
      newClass: { id: newClassId, name: trimmedNewName },
      movedStudents: movableIds.length,
      migratedScores: migrated,
      copiedAssignments,
      skipped
    });
  })
);

adminRouter.post(
  "/classes/:classId/merge",
  asyncHandler(async (req, res) => {
    // ADMIN: Merge one class into another — the inverse of a split. The class in the
    // URL is the one that disappears; its students, marks, assignments and
    // class-scoped records all move into `targetClassId`.
    //
    // As with the split, NO SCORE IS LOST: marks are re-keyed onto the surviving
    // class (copy-first, delete-after) before anything is removed, and the source
    // class is only deleted once it is verifiably empty of students and marks.
    const { classId } = req.params;
    const { targetClassId, targetName } = req.body || {};

    const sourceClass = await getClassById(classId);
    if (!sourceClass) return res.status(404).json({ error: "Class not found" });
    if (!targetClassId) return res.status(400).json({ error: "Choose the class to merge into" });
    if (String(targetClassId) === String(classId)) {
      return res.status(400).json({ error: "A class cannot be merged into itself" });
    }
    const targetClass = await getClassById(targetClassId);
    if (!targetClass) return res.status(400).json({ error: "The class to merge into no longer exists" });

    const stepError = (step, err) => {
      const detail = err?.originalError?.message || err?.message || String(err);
      console.error(`[merge] ${step}:`, err);
      const e = new Error(`${step} — ${detail}`);
      e.statusCode = 400;
      return e;
    };

    const sourceStudents = await listStudentsByClass(classId);
    const movedIds = sourceStudents.map((s) => String(s.studentId || "").trim()).filter(Boolean);

    // Sweep up any score rows still keyed to the source class (e.g. left behind by
    // an earlier move) so nothing stays behind to be cascade-deleted.
    let leftoverStudentIds = [];
    try {
      const { data: leftoverScores } = await SafeDatabase.query(
        "scores",
        [["classId", "==", classId]],
        { pageSize: 1000 }
      );
      leftoverStudentIds = (leftoverScores || []).map((s) => String(s.studentId || "").trim()).filter(Boolean);
    } catch (err) {
      console.error("[merge] leftover-score scan skipped:", err?.originalError?.message || err?.message || err);
    }

    // 1) Re-key every mark onto the surviving class BEFORE touching the roster.
    let migrated = 0;
    try {
      ({ migrated } = await migrateScoresToClass({
        studentIds: [...new Set([...movedIds, ...leftoverStudentIds])],
        fromClassId: classId,
        toClassId: targetClassId
      }));
    } catch (err) {
      throw stepError("Could not move the students' existing scores (no scores were changed)", err);
    }

    // 2) Move the students across.
    try {
      const studentOps = movedIds.map((studentId) => ({
        type: "update",
        collectionName: "students",
        docId: studentId.toLowerCase(),
        data: { classId: targetClassId }
      }));
      for (let i = 0; i < studentOps.length; i += 50) {
        await SafeDatabase.batchWrite(studentOps.slice(i, i + 50));
      }
    } catch (err) {
      throw stepError("Could not move the students into the target class", err);
    }

    // 3) BEST EFFORT: keep the surviving class staffed by copying any subject-teacher
    //    assignment the source had but the target lacks. Never aborts the merge.
    let copiedAssignments = 0;
    try {
      const [sourceAssignments, targetAssignments] = await Promise.all([
        listAssignmentsByClass(classId),
        listAssignmentsByClass(targetClassId)
      ]);
      const existing = new Set(
        targetAssignments.map((a) => `${String(a.teacherUsername || "").toLowerCase()}|${a.subjectId}`)
      );
      for (const a of sourceAssignments) {
        const key = `${String(a.teacherUsername || "").toLowerCase()}|${a.subjectId}`;
        if (existing.has(key)) continue;
        existing.add(key);
        await createAssignment({ teacherUsername: a.teacherUsername, classId: targetClassId, subjectId: a.subjectId });
        copiedAssignments++;
      }
    } catch (err) {
      console.error("[merge] subject-teacher copy skipped:", err?.originalError?.message || err?.message || err);
    }

    // 4) BEST EFFORT: re-point class-scoped records so they survive the source
    //    class being removed (these ids are student-keyed, so no key conflicts).
    const reassigned = {};
    for (const collectionName of ["remarks", "releases", "learningActivities"]) {
      try {
        const { data } = await SafeDatabase.query(
          collectionName,
          [["classId", "==", classId]],
          { pageSize: 1000 }
        );
        for (const row of data || []) {
          await SafeDatabase.updateWithValidation(collectionName, row.id, { classId: targetClassId });
        }
        reassigned[collectionName] = (data || []).length;
      } catch (err) {
        console.error(`[merge] ${collectionName} re-point skipped:`, err?.originalError?.message || err?.message || err);
        reassigned[collectionName] = "skipped";
      }
    }

    // 5) Rename the surviving class if asked (e.g. "JSS 1A" -> "JSS 1").
    const trimmedTargetName = String(targetName || "").trim();
    let targetFinalName = targetClass.name;
    if (trimmedTargetName && trimmedTargetName.toLowerCase() !== String(targetClass.name || "").trim().toLowerCase()) {
      try {
        const allClasses = await listClasses();
        const taken = allClasses.some(
          (c) =>
            c.id !== targetClassId &&
            c.id !== classId &&
            String(c.name || "").trim().toLowerCase() === trimmedTargetName.toLowerCase()
        );
        if (!taken) {
          await updateClass(targetClassId, { name: trimmedTargetName });
          targetFinalName = trimmedTargetName;
        }
      } catch (err) {
        console.error("[merge] target rename skipped:", err?.originalError?.message || err?.message || err);
      }
    }

    // 6) Remove the emptied source class — but only if it is truly empty, so a
    //    student or a leftover mark can never be cascade-deleted along with it.
    let deleted = false;
    let warning = null;
    try {
      const remainingStudents = await listStudentsByClass(classId);
      const { data: remainingScores } = await SafeDatabase.query(
        "scores",
        [["classId", "==", classId]],
        { pageSize: 1000 }
      );
      const remaining = (remainingStudents || []).length;
      const remainingMarks = (remainingScores || []).length;
      if (remaining > 0 || remainingMarks > 0) {
        warning = `"${sourceClass.name}" still held ${remaining} student(s) and ${remainingMarks} score record(s) after the merge, so it was left in place — move those across before deleting it.`;
      } else {
        await SafeDatabase.deleteWithValidation("classes", classId);
        deleted = true;
      }
    } catch (err) {
      console.error("[merge] source class delete skipped:", err?.originalError?.message || err?.message || err);
      warning = `"${sourceClass.name}" could not be removed automatically — delete it once you have checked it is empty.`;
    }

    return res.json({
      success: true,
      sourceClass: { id: classId, name: sourceClass.name, deleted },
      targetClass: { id: targetClassId, name: targetFinalName },
      movedStudents: movedIds.length,
      migratedScores: migrated,
      copiedAssignments,
      reassigned,
      warning
    });
  })
);

adminRouter.get(
  "/subjects",
  asyncHandler(async (req, res) => {
    const subjects = await listSubjects();
    return res.json({ subjects });
  })
);

adminRouter.post(
  "/subjects",
  asyncHandler(async (req, res) => {
    const { name, level, track, maxScore } = req.body || {};
    if (!name || !level) return res.status(400).json({ error: "Missing name or level" });
    const created = await createSubject({ 
      name: String(name),
      level: String(level),
      track: track ? String(track) : null,
      maxScore: Number(maxScore) === 50 ? 50 : 100
    });
    return res.status(201).json(created);
  })
);

adminRouter.delete(
  "/subjects/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await deleteSubject(id);
    return res.json({ success: true });
  })
);

adminRouter.post(
  "/assignments",
  asyncHandler(async (req, res) => {
    let { teacherUsername, classId, subjectId } = req.body || {};
    const normalizedTeacherUsername = teacherUsername ? String(teacherUsername).toLowerCase().trim() : null;
    
    // Validation: Require teacher and AT LEAST one of (subjectId/subjectIds)
    // classId/classIds are now optional as the system auto-expands subjects to all matching classes
    if (!normalizedTeacherUsername || (!subjectId && !req.body.subjectIds)) {
      return res.status(400).json({ error: "Missing teacherUsername or subject selection" });
    }

    const classIds = Array.isArray(req.body.classIds) ? req.body.classIds : (classId ? [classId] : []);
    const subjectIds = Array.isArray(req.body.subjectIds) ? req.body.subjectIds : [subjectId];

    // Clear old assignments if updating in bulk for a teacher
    if (normalizedTeacherUsername && (req.body.classIds || req.body.subjectIds)) {
      await deleteAssignmentsByTeacher(normalizedTeacherUsername);
    }

    const assignmentPromises = [];
    
    const normalizeLevel = (value) => {
      const normalized = String(value || '').trim().toUpperCase();
      if (['PRY', 'NUR', 'PRIMARY'].includes(normalized) || normalized.startsWith('PRE')) return 'Primary';
      if (normalized.startsWith('JSS') || normalized.includes('JUNIOR SECONDARY') || normalized.startsWith('JR')) return 'JSS';
      if (normalized.startsWith('SSS') || normalized.includes('SENIOR SECONDARY') || normalized.startsWith('SR')) return 'SSS';
      return normalized;
    };

    // Pre-fetch subject info to determine levels
    const subjectDocs = await Promise.all(subjectIds.filter(id => !!id).map(id => getSubjectById(id)));
    const subjectMap = Object.fromEntries(subjectDocs.filter(s => !!s).map(s => [s.id, s]));

    // Determine all required levels from the subjects
    const requiredLevels = new Set();
    for (const sId of subjectIds) {
      if (subjectMap[sId]?.level) {
        requiredLevels.add(normalizeLevel(subjectMap[sId].level));
      }
    }

    // Logic:
    // - For each subject selected:
    //   - If it's a Primary subject: ONLY assign it to classes in 'classIds' that are 'Primary'
    //   - If it's a Secondary subject: assign it to ALL matching classes at that level (JSS/SSS)
    const allClasses = await listClasses();
    for (const sId of subjectIds) {
      const subject = subjectMap[sId];
      if (!subject) continue;

      const subjectLevel = normalizeLevel(subject.level);
      const isPrimarySubject = subjectLevel === 'Primary';
      
      const targetClasses = allClasses.filter(cls => {
        const levelMatch = normalizeLevel(cls.level) === subjectLevel;
        if (!levelMatch) return false;

        // If it's Primary, it MUST be in the specifically selected classIds
        if (isPrimarySubject) {
          return classIds.includes(cls.id);
        }
        
        // If it's Secondary, assign to all classes at that level (or filter by classIds if provided)
        return classIds.length > 0 ? classIds.includes(cls.id) : true;
      });

      for (const cls of targetClasses) {
        assignmentPromises.push(
          createAssignment({
            teacherUsername: normalizedTeacherUsername,
            classId: String(cls.id),
            subjectId: String(sId)
          })
        );
      }
    }

    const assignments = await Promise.all(assignmentPromises);
    return res.status(201).json({ 
      count: assignments.length, 
      assignments,
      message: assignments.length > 0 
        ? `✅ Created ${assignments.length} assignments across all classes at the required levels`
        : "⚠️ No assignments created. Check subject/class levels."
    });
  })
);

adminRouter.get(
  "/grading-scale",
  asyncHandler(async (req, res) => {
    const scale = await getGradingScale();
    return res.json(scale || {});
  })
);

adminRouter.post(
  "/grading-scale",
  asyncHandler(async (req, res) => {
    const { grades } = req.body || {};
    if (!Array.isArray(grades) || grades.length === 0) return res.status(400).json({ error: "Missing grades" });
    const scale = await setGradingScale({ grades });
    return res.json(scale);
  })
);

adminRouter.post(
  "/publish-results",
  asyncHandler(async (req, res) => {
    const { classId, session, term } = req.body || {};
    if (!classId || !session || !term) return res.status(400).json({ error: "Missing fields" });
    const published = await publishResults({
      classId: String(classId),
      session: String(session),
      term: String(term),
      publishedBy: req.user.username
    });

    // Notify parents in the background
    const students = await listStudentsByClass(classId);
    const notificationPromises = students
      .filter((s) => s.parentEmail)
      .map((s) => {
        return sendEmail({
          to: s.parentEmail,
          subject: `Results Published: ${term} Term ${session}`,
          html: `
            <h1>Results are Out!</h1>
            <p>Dear ${s.parentName},</p>
            <p>The results for <strong>${s.firstName} ${s.lastName}</strong> for the <strong>${term} Term (${session})</strong> have been published.</p>
            <p>You can now log in to the parent portal to view the report card: <a href="${process.env.FRONTEND_ORIGIN || 'https://folushovictory.netlify.app'}/login">${process.env.FRONTEND_ORIGIN || 'https://folushovictory.netlify.app'}/login</a></p>
          `
        }).catch((err) => console.error(`Failed to notify parent of ${s.studentId}:`, err));
      });
    
    // We await these so we know if they were sent before finishing the request.
    // For large classes, we might want to make this fully background, but for now this is safer.
    await Promise.all(notificationPromises);

    return res.json(published);
  })
);

adminRouter.post(
  "/term-meta",
  asyncHandler(async (req, res) => {
    const { session, term, resumptionDate } = req.body || {};
    if (!session || !term || !resumptionDate) return res.status(400).json({ error: "Missing fields" });
    const meta = await setTermMeta({ session: String(session), term: String(term), resumptionDate: String(resumptionDate) });
    return res.json(meta);
  })
);

adminRouter.post(
  "/remarks/principal",
  asyncHandler(async (req, res) => {
    // ADMIN: Set principal remarks for any student, regardless of form teacher assignment
    const { session, term, studentId, principalRemark } = req.body || {};
    if (!session || !term || !studentId) return res.status(400).json({ error: "Missing fields" });
    await setPrincipalRemark({
      session: String(session),
      term: String(term),
      studentId: String(studentId),
      principalRemark: principalRemark ? String(principalRemark) : "",
      setBy: req.user.username
    });
    return res.json({ ok: true });
  })
);

adminRouter.post(
  "/remarks/teacher",
  asyncHandler(async (req, res) => {
    // ADMIN: Set teacher/form teacher remarks for any student, regardless of form teacher assignment
    const { session, term, studentId, teacherRemark } = req.body || {};
    if (!session || !term || !studentId) return res.status(400).json({ error: "Missing fields" });
    await setTeacherRemark({
      session: String(session),
      term: String(term),
      studentId: String(studentId),
      teacherRemark: teacherRemark ? String(teacherRemark) : "",
      setBy: req.user.username
    });
    return res.json({ ok: true });
  })
);

adminRouter.get(
  "/school-settings",
  asyncHandler(async (req, res) => {
    const settings = await getSchoolSettings();
    return res.json(settings);
  })
);

adminRouter.get(
  "/activity-logs",
  asyncHandler(async (req, res) => {
    const { teacher, limit = 25 } = req.query;
    const constraints = teacher ? [["actor", "==", String(teacher)]] : [];
    const { data: logs } = await SafeDatabase.query(
      "activityLogs",
      constraints,
      { 
        pageSize: Math.min(Number(limit), 100), 
        orderBy: "createdAt", 
        orderDirection: "desc" 
      }
    );
    return res.json({ logs });
  })
);

adminRouter.delete(
  "/activity-logs/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await SafeDatabase.deleteWithValidation("activityLogs", id);
    return res.json({ success: true, message: "Activity log deleted successfully." });
  })
);

adminRouter.delete(
  "/activity-logs",
  asyncHandler(async (req, res) => {
    const { getSupabase } = await import("../supabase.js");
    const { error } = await getSupabase()
      .from("activityLogs")
      .delete()
      .neq("id", "");
    if (error) throw error;
    return res.json({ success: true, message: "All activity logs cleared." });
  })
);


adminRouter.post(
  "/school-settings",
  asyncHandler(async (req, res) => {
    const settings = await setSchoolSettings(req.body);
    return res.json(settings);
  })
);

adminRouter.post(
  "/results/release",
  asyncHandler(async (req, res) => {
    // ADMIN: Release results for any student, regardless of form teacher assignment
    const { session, term, studentId, released } = req.body || {};
    if (!session || !term || !studentId) return res.status(400).json({ error: "Missing fields" });
    const student = await getStudentById(String(studentId));
    if (!student) return res.status(404).json({ error: "Student not found" });
    if (!student.classId) return res.status(400).json({ error: "Student record is missing classId" });
    const result = await setReleaseStatus({
      session: String(session),
      term: String(term),
      studentId: String(studentId),
      classId: student.classId,
      released: !!released
    });

    // Optional: Send email notification if released
    if (!!released) {
      (async () => {
        try {
          if (student.parentUsername) {
            const parent = await getUserByUsername(student.parentUsername);
            if (parent && parent.email) {
              await sendResultReleasedEmail({
                parentEmail: parent.email,
                parentName: parent.displayName,
                studentName: `${student.firstName} ${student.lastName}`,
                session: String(session),
                term: String(term)
              });
            }
          }
        } catch (err) {
          console.error("Failed to send release notification email:", err);
        }
      })();
    }

    return res.json(result);
  })
);
