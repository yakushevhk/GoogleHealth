pluginManagement {
    repositories {
        google()
        maven("https://cache-redirector.jetbrains.com/maven-central")
        maven("https://repo1.maven.org/maven2")
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        maven("https://cache-redirector.jetbrains.com/maven-central")
        maven("https://repo1.maven.org/maven2")
        mavenCentral()
    }
}
rootProject.name = "HealthCanvasAndroid"
include(":app")
