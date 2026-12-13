import java.nio.file.Files

plugins {
    id("com.android.application")
}

val webAssets = rootProject.file("../dist")
val pairingAssets = layout.buildDirectory.dir("generated/vfPairing")
val syncPairingAssets by tasks.registering(Sync::class) {
    // The parent directory contains server-only material. Never use it as an asset root.
    from(rootProject.file("../.tryon-local/mobile")) {
        include("vf-server.pem", "vf-pair.txt")
        into("mobile")
        eachFile {
            check(!Files.isSymbolicLink(file.toPath())) { "配对文件不能是符号链接" }
        }
    }
    into(pairingAssets)
}

android {
    namespace = "com.vfitting.app"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "com.vfitting.app"
        minSdk = 29
        targetSdk = 35
        versionCode = 10
        testInstrumentationRunner = "com.vfitting.app.TryOnLive"
        versionName = "2.3.1"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // Map the model straight from the APK. Compress JNI libraries for all ABIs,
    // so the installer extracts only the libraries needed by this device.
    androidResources { noCompress += "onnx" }
    packaging { jniLibs.useLegacyPackaging = true }
    sourceSets["main"].assets.setSrcDirs(listOf(webAssets, pairingAssets))
}

tasks.named("preBuild") {
    dependsOn(syncPairingAssets)
    doFirst {
        check(webAssets.resolve("index.html").isFile) {
            "缺少 dist/index.html，请先在项目根目录执行 npm run build"
        }
    }
}

dependencies {
    implementation("androidx.core:core:1.13.1")
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.23.2")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    constraints {
        implementation("org.jetbrains.kotlin:kotlin-stdlib:1.9.24")
        implementation("androidx.collection:collection:1.1.0")
        implementation("androidx.profileinstaller:profileinstaller:1.3.1")
    }
}
