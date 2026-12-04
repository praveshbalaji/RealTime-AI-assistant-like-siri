plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val rootEnvFile = rootProject.file("../../.env")
val localGeminiKey: String = if (rootEnvFile.exists()) {
    val line = rootEnvFile.readLines().firstOrNull { it.trim().startsWith("GEMINI_API_KEY=") } ?: ""
    line.substringAfter("=", "").trim().trim('"', '\'')
} else ""

android {
    namespace = "com.pb.minnie"
    compileSdk = 34

    buildFeatures {
        buildConfig = true
    }

    defaultConfig {
        applicationId = "com.pb.minnie"
        minSdk = 24
        targetSdk = 34
        versionCode = 6
        versionName = "1.0.6"
        buildConfigField("String", "DEFAULT_GEMINI_KEY", "\"$localGeminiKey\"")
    }

    signingConfigs {
        create("release") {
            storeFile = file("../minnie-release.jks")
            storePassword = "MinnieRelease2026!"
            keyAlias = "minnie"
            keyPassword = "MinnieRelease2026!"
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
        debug {
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
}
