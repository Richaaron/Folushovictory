package com.folushovictory.schools

import android.os.Bundle
import android.text.InputType
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.core.widget.addTextChangedListener
import androidx.fragment.app.Fragment
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.folushovictory.schools.api.RetrofitClient
import com.folushovictory.schools.models.Teacher
import com.folushovictory.schools.models.TeacherCreateRequest
import com.folushovictory.schools.models.TeacherUpdateRequest
import com.google.android.material.floatingactionbutton.FloatingActionButton
import kotlinx.coroutines.launch

class TeachersFragment : Fragment() {
    private lateinit var recyclerView: RecyclerView
    private lateinit var fabAdd: FloatingActionButton
    private lateinit var etSearchTeachers: EditText
    private lateinit var btnRefreshTeachers: Button
    private lateinit var tvTeacherCount: TextView
    private var allTeachers: List<Teacher> = emptyList()
    private var allClasses: List<com.folushovictory.schools.models.Class> = emptyList()
    
    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View? {
        return inflater.inflate(R.layout.fragment_teachers_management, container, false)
    }
    
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        
        recyclerView = view.findViewById(R.id.recyclerView)
        etSearchTeachers = view.findViewById(R.id.etSearchTeachers)
        btnRefreshTeachers = view.findViewById(R.id.btnRefreshTeachers)
        tvTeacherCount = view.findViewById(R.id.tvTeacherCount)
        recyclerView.layoutManager = LinearLayoutManager(requireContext())
        
        fabAdd = view.findViewById(R.id.fabAdd)
        fabAdd.setOnClickListener {
            showTeacherDialog()
        }

        btnRefreshTeachers.setOnClickListener {
            loadTeachers()
        }

        etSearchTeachers.addTextChangedListener {
            filterTeachers(it?.toString().orEmpty())
        }
        
        loadClasses()
        loadTeachers()
    }
    
    private fun loadClasses() {
        lifecycleScope.launch {
            try {
                val response = RetrofitClient.api.getClasses()
                if (response.isSuccessful && response.body() != null) {
                    allClasses = response.body()!!.classes
                }
            } catch (_: Exception) {
                // Class list is only needed for form-class selection; ignore failures here.
            }
        }
    }
    
    private fun loadTeachers() {
        lifecycleScope.launch {
            try {
                val response = RetrofitClient.api.getTeachers()
                if (response.isSuccessful && response.body() != null) {
                    allTeachers = response.body()!!.teachers
                    updateTeacherList(allTeachers)
                } else {
                    Toast.makeText(requireContext(), "Failed to load teachers", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Exception) {
                Toast.makeText(requireContext(), "Error: ${e.message}", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun updateTeacherList(teachers: List<Teacher>) {
        tvTeacherCount.text = "${teachers.size} teachers"
        recyclerView.adapter = TeacherAdapter(teachers) { teacher ->
            showTeacherDialog(teacher)
        }
    }

    private fun filterTeachers(query: String) {
        val filtered = allTeachers.filter { teacher ->
            val search = query.trim().lowercase()
            teacher.displayName.lowercase().contains(search) ||
            teacher.username.lowercase().contains(search) ||
            teacherFormClassNames(teacher).any { it.lowercase().contains(search) }
        }
        updateTeacherList(filtered)
    }

    private fun teacherFormClassIds(teacher: Teacher): List<String> {
        val ids = teacher.formClassIds
        if (!ids.isNullOrEmpty()) return ids
        return teacher.formClassId?.let { listOf(it) } ?: emptyList()
    }

    private fun teacherFormClassNames(teacher: Teacher): List<String> {
        return teacherFormClassIds(teacher).mapNotNull { id -> allClasses.find { it.id == id }?.name }
    }

    private fun showTeacherDialog(teacher: Teacher? = null) {
        val title = if (teacher == null) "Add Teacher" else "Edit Teacher"

        val displayNameInput = EditText(requireContext()).apply {
            hint = "Display name"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
            setText(teacher?.displayName ?: "")
        }

        val emailInput = EditText(requireContext()).apply {
            hint = "Email (optional)"
            inputType = InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
            setText(teacher?.email ?: "")
        }

        // A teacher may be form teacher for more than one class.
        val selectedFormClassIds = teacherFormClassIds(teacher ?: Teacher(username = "", displayName = "")).toMutableSet()

        fun selectedNamesText(): String {
            val names = selectedFormClassIds.mapNotNull { id -> allClasses.find { it.id == id }?.name }
            return "Form classes: " + (if (names.isEmpty()) "None" else names.joinToString(", "))
        }

        val formClassLabel = TextView(requireContext()).apply {
            text = selectedNamesText()
            setPadding(0, 24, 0, 8)
        }

        val formClassButton = Button(requireContext()).apply {
            text = "Select form classes"
            setOnClickListener {
                if (allClasses.isEmpty()) {
                    Toast.makeText(requireContext(), "Classes are still loading", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                val names = allClasses.map { it.name }.toTypedArray()
                val checked = allClasses.map { selectedFormClassIds.contains(it.id) }.toBooleanArray()
                AlertDialog.Builder(requireContext())
                    .setTitle("Form classes")
                    .setMultiChoiceItems(names, checked) { _, which, isChecked ->
                        val id = allClasses[which].id
                        if (isChecked) selectedFormClassIds.add(id) else selectedFormClassIds.remove(id)
                        formClassLabel.text = selectedNamesText()
                    }
                    .setPositiveButton("OK", null)
                    .show()
            }
        }

        val container = LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 24, 32, 0)
            addView(displayNameInput)
            addView(emailInput)
            addView(formClassButton)
            addView(formClassLabel)
        }

        AlertDialog.Builder(requireContext())
            .setTitle(title)
            .setView(container)
            .setPositiveButton("Save") { _, _ ->
                val displayName = displayNameInput.text.toString().trim()
                val email = emailInput.text.toString().trim().takeIf { it.isNotEmpty() }
                if (displayName.isBlank()) {
                    Toast.makeText(requireContext(), "Display name is required", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }

                val formClassIds = selectedFormClassIds.toList()

                lifecycleScope.launch {
                    try {
                        if (teacher == null) {
                            val request = TeacherCreateRequest(displayName = displayName, email = email, formClassIds = formClassIds)
                            val createResponse = RetrofitClient.api.createTeacher(request)
                            if (createResponse.isSuccessful) {
                                Toast.makeText(requireContext(), "Teacher created", Toast.LENGTH_SHORT).show()
                                loadTeachers()
                            } else {
                                Toast.makeText(requireContext(), "Failed to create teacher", Toast.LENGTH_SHORT).show()
                            }
                        } else {
                            val request = TeacherUpdateRequest(displayName = displayName, email = email, formClassIds = formClassIds)
                            val updateResponse = RetrofitClient.api.updateTeacher(teacher.username, request)
                            if (updateResponse.isSuccessful) {
                                Toast.makeText(requireContext(), "Teacher updated", Toast.LENGTH_SHORT).show()
                                loadTeachers()
                            } else {
                                Toast.makeText(requireContext(), "Failed to update teacher", Toast.LENGTH_SHORT).show()
                            }
                        }
                    } catch (e: Exception) {
                        Toast.makeText(requireContext(), "Error: ${e.message}", Toast.LENGTH_SHORT).show()
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }
}
