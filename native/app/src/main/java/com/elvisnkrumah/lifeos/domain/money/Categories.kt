package com.elvisnkrumah.lifeos.domain.money

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Checkroom
import androidx.compose.material.icons.rounded.ContentCut
import androidx.compose.material.icons.rounded.DirectionsBus
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.LocalHospital
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Receipt
import androidx.compose.material.icons.rounded.Restaurant
import androidx.compose.material.icons.rounded.School
import androidx.compose.material.icons.rounded.Subscriptions
import androidx.compose.material.icons.rounded.VolunteerActivism
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector

enum class BudgetBucket { Fixed, Flexible, Giving }

/** The fixed spending taxonomy — the same ids, labels, buckets and hints as src/lib/categories.ts. */
data class Category(
    val id: String,
    val label: String,
    val icon: ImageVector,
    val color: Color,
    val hints: List<String>,
    val bucket: BudgetBucket = BudgetBucket.Flexible,
)

val CATEGORIES = listOf(
    Category("food", "Food & Drink", Icons.Rounded.Restaurant, Color(0xFFF97316), listOf("food", "chop", "lunch", "breakfast", "dinner", "snack", "eat", "restaurant", "waakye", "banku", "jollof", "drink", "water"), BudgetBucket.Fixed),
    Category("transport", "Transport", Icons.Rounded.DirectionsBus, Color(0xFF06B6D4), listOf("transport", "trotro", "uber", "bolt", "taxi", "fare", "fuel", "petrol", "bus", "travel"), BudgetBucket.Fixed),
    Category("housing", "Rent & Utilities", Icons.Rounded.Home, Color(0xFF8B5CF6), listOf("rent", "ecg", "electricity", "light bill", "water bill", "gas", "utility", "landlord"), BudgetBucket.Fixed),
    Category("connectivity", "Data & Airtime", Icons.Rounded.Wifi, Color(0xFF3B82F6), listOf("data", "bundle", "airtime", "mtn", "vodafone", "telecel", "at ", "credit", "wifi", "internet"), BudgetBucket.Fixed),
    Category("education", "Education", Icons.Rounded.School, Color(0xFF0EA5E9), listOf("school", "fees", "tuition", "book", "exam", "course", "clerk", "hostel", "printing", "handout"), BudgetBucket.Fixed),
    Category("health", "Health", Icons.Rounded.LocalHospital, Color(0xFFEF4444), listOf("health", "hospital", "drug", "medicine", "pharmacy", "clinic", "mri", "scan", "lab", "insurance"), BudgetBucket.Fixed),
    Category("giving", "Giving & Tithe", Icons.Rounded.VolunteerActivism, Color(0xFF10B981), listOf("giving", "tithe", "offering", "sowing", "church", "seed", "donation", "contribution", "bishop"), BudgetBucket.Giving),
    Category("people", "Family & Friends", Icons.Rounded.Groups, Color(0xFFEC4899), listOf("mum", "mom", "dad", "sister", "brother", "family", "gift", "babe", "friend"), BudgetBucket.Flexible),
    Category("shopping", "Shopping", Icons.Rounded.Checkroom, Color(0xFFA855F7), listOf("temu", "shop", "clothes", "shoe", "kettle", "phone", "laptop", "gadget", "order", "oraimo"), BudgetBucket.Flexible),
    Category("subscriptions", "Subscriptions", Icons.Rounded.Subscriptions, Color(0xFF6366F1), listOf("claude", "netflix", "spotify", "subscription", "pro", "chatgpt", "canva", "youtube", "plan"), BudgetBucket.Flexible),
    Category("personal", "Personal Care", Icons.Rounded.ContentCut, Color(0xFFF59E0B), listOf("barber", "haircut", "salon", "soap", "omo", "toiletries", "laundry", "grooming"), BudgetBucket.Flexible),
    Category("fees", "Fees & Charges", Icons.Rounded.Receipt, Color(0xFF64748B), listOf("fee", "charge", "levy", "commission", "e-levy", "withdrawal charge", "bank charge"), BudgetBucket.Fixed),
    Category("other", "Other", Icons.Rounded.MoreHoriz, Color(0xFF94A3B8), emptyList(), BudgetBucket.Flexible),
)

private val BY_ID = CATEGORIES.associateBy { it.id }

fun category(id: String?): Category? = BY_ID[id]

fun categoryBucket(id: String?): BudgetBucket = BY_ID[id]?.bucket ?: BudgetBucket.Flexible

/** Best guess from free text; null rather than a wrong guess. */
fun guessCategory(source: String, note: String? = null): String? {
    val hay = "$source ${note ?: ""}".lowercase()
    if (hay.isBlank()) return null
    var best: Pair<String, Int>? = null
    for (c in CATEGORIES) for (h in c.hints) {
        if (!hay.contains(h)) continue
        if (best == null || h.length > best.second) best = c.id to h.length
    }
    return best?.first
}
