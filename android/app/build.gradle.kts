plugins {
    id("com.android.application")
}

val webAssets = rootProject.file("../dist")

android {
    namespace = "com.vfitting.app"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "com.vfitting.app"
        minSdk = 29
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets["main"].assets.setSrcDirs(listOf(webAssets))
}

tasks.named("preBuild") {
    doFirst {
        check(webAssets.resolve("index.html").isFile) {
            "缺少 dist/index.html，请先在项目根目录执行 npm run build"
        }
    }
}

dependencies {
    implementation("androidx.core:core:1.13.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    constraints {
        implementation("org.jetbrains.kotlin:kotlin-stdlib:1.9.24")
        implementation("androidx.collection:collection:1.1.0")
        implementation("androidx.profileinstaller:profileinstaller:1.3.1")
    }
}
