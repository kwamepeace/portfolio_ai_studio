import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

// Supabase URL and publishable key: CI passes them as env vars; locally they
// come from the web app's .env, so there is one place to change them. Both are
// public by design. The service-role key must never be read here.
val webEnv = Properties().apply {
    val f = rootProject.file("../.env")
    if (f.exists()) f.forEachLine { line ->
        val i = line.indexOf('=')
        if (i > 0 && !line.trimStart().startsWith("#")) setProperty(line.substring(0, i).trim(), line.substring(i + 1).trim().trim('"'))
    }
}
fun config(env: String, webKey: String): String =
    System.getenv(env) ?: webEnv.getProperty(webKey) ?: ""

// Firebase (push) settings, read from google-services.json at build time —
// CI writes it from a secret; locally, keep a copy in native/app (gitignored).
// Firebase is initialised by hand from these, instead of through the
// google-services plugin, because the plugin refuses to build the ".dev"
// preview: the Firebase project only registers the production package.
// No file → empty values → the app runs without push rather than crashing.
val firebase: Map<String, String> = run {
    val f = file("google-services.json").takeIf { it.exists() } ?: return@run emptyMap()
    @Suppress("UNCHECKED_CAST")
    val json = groovy.json.JsonSlurper().parse(f) as Map<String, Any?>
    val project = json["project_info"] as Map<String, Any?>
    val client = (json["client"] as List<Map<String, Any?>>).firstOrNull {
        ((it["client_info"] as Map<String, Any?>)["android_client_info"] as Map<String, Any?>)["package_name"] == "com.elvisnkrumah.lifeos"
    } ?: return@run emptyMap()
    mapOf(
        "APP_ID" to ((client["client_info"] as Map<String, Any?>)["mobilesdk_app_id"] as String),
        "API_KEY" to (((client["api_key"] as List<Map<String, Any?>>).first())["current_key"] as String),
        "PROJECT_ID" to (project["project_id"] as String),
        "SENDER_ID" to (project["project_number"] as String),
    )
}

android {
    namespace = "com.elvisnkrumah.lifeos"
    compileSdk = 36

    defaultConfig {
        // Same id as the Capacitor app, so this installs over it as an update.
        applicationId = "com.elvisnkrumah.lifeos"
        minSdk = 26
        targetSdk = 36
        versionCode = (System.getenv("LIFEOS_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("LIFEOS_VERSION_NAME") ?: "6.0-dev"

        buildConfigField("String", "SUPABASE_URL", "\"${config("LIFEOS_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL")}\"")
        buildConfigField("String", "SUPABASE_KEY", "\"${config("LIFEOS_SUPABASE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")}\"")
        buildConfigField("String", "SITE_URL", "\"https://kwamepeace.vercel.app\"")
        resValue("string", "app_name", "Life OS")
        for (k in listOf("APP_ID", "API_KEY", "PROJECT_ID", "SENDER_ID")) buildConfigField("String", "FCM_$k", "\"${firebase[k] ?: ""}\"")
    }

    // One permanent release key (PKCS12) from CI secrets — the same key the
    // Capacitor build signs with, which is what lets this install as an update.
    val keystorePath: String? = System.getenv("LIFEOS_KEYSTORE")
    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storeType = "pkcs12"
                storePassword = System.getenv("LIFEOS_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("LIFEOS_KEY_ALIAS") ?: "lifeos"
                keyPassword = System.getenv("LIFEOS_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = false
        }
        // The preview build installs beside the current app instead of over
        // it, until the native app can do everything the old one does.
        debug {
            applicationIdSuffix = ".dev"
            versionNameSuffix = "-preview"
            resValue("string", "app_name", "Life OS Preview")
            // CI's debug key changes every run; the release key lets each preview update the last.
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    testOptions.unitTests.isReturnDefaultValues = true
    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }
    // The web app's bundled Bible, copied in at build time (see copyBible).
    sourceSets.getByName("main").assets.srcDir("build/generated/bible-assets")

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "/META-INF/versions/9/previous-compilation-data.bin")
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

// One source of Scripture for web and app: public/bible → assets/bible.
val copyBible by tasks.registering(Sync::class) {
    from(rootProject.file("../public/bible")) { into("bible") }
    into(layout.buildDirectory.dir("generated/bible-assets"))
}
tasks.named("preBuild") { dependsOn(copyBible) }

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.fragment.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.androidx.work.runtime)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.biometric)
    implementation(libs.glance.appwidget)
    implementation(libs.glance.material3)
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons)
    implementation(libs.compose.animation)
    debugImplementation(libs.compose.ui.tooling)

    implementation(platform(libs.supabase.bom))
    implementation(libs.supabase.auth)
    implementation(libs.supabase.postgrest)
    implementation(libs.supabase.storage)
    implementation(libs.ktor.client.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)

    testImplementation(libs.junit)
}
