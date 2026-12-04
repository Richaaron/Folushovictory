package com.folushovictory.schools.models

data class Teacher(
    val username: String,
    val displayName: String,
    val email: String? = null,
    val assignedSubjectIds: List<String>? = null,
    val selectedClassIds: List<String>? = null,
    val formClassId: String? = null,
    val formClassIds: List<String>? = null
)

data class TeachersResponse(
    val teachers: List<Teacher>
)
