import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const manifestPath = resolve(root, 'android/app/src/main/AndroidManifest.xml');
const iconPath = resolve(root, 'android-assets/ic_launcher_cane.xml');
const drawableDirectory = resolve(root, 'android/app/src/main/res/drawable');
const xmlDirectory = resolve(root, 'android/app/src/main/res/xml');
const javaDirectory = resolve(root, 'android/app/src/main/java/com/evisruiz/mymcampo');
const activityPath = resolve(javaDirectory, 'MainActivity.java');
const gradlePath = resolve(root, 'android/app/build.gradle');
const manifest = await readFile(manifestPath, 'utf8');
const iconReference = /android:icon="@mipmap\/ic_launcher"/;

if (!iconReference.test(manifest)) {
  throw new Error('No se encontró el icono predeterminado de la aplicación Android.');
}

await mkdir(drawableDirectory, { recursive: true });
await copyFile(iconPath, resolve(drawableDirectory, 'ic_launcher_cane.xml'));
await mkdir(xmlDirectory, { recursive: true });
await copyFile(resolve(root, 'android-assets/update_paths.xml'), resolve(xmlDirectory, 'update_paths.xml'));
await copyFile(resolve(root, 'android-assets/MymNativePlugin.java'), resolve(javaDirectory, 'MymNativePlugin.java'));
await copyFile(resolve(root, 'android-assets/UpdateFileProvider.java'), resolve(javaDirectory, 'UpdateFileProvider.java'));
if (!manifest.includes('</application>') || !manifest.includes('</manifest>')) throw new Error('El manifiesto Android no tiene el formato esperado.');
const configuredManifest = manifest.replace(iconReference, 'android:icon="@drawable/ic_launcher_cane"')
  .replace('</application>', `<provider
            android:name=".UpdateFileProvider"
            android:authorities="\${applicationId}.updates"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/update_paths" />
        </provider>
    </application>`)
  .replace('</manifest>', `    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
</manifest>`);
await writeFile(manifestPath, configuredManifest);
const activity = await readFile(activityPath, 'utf8');
const activityClass = /public class MainActivity extends BridgeActivity\s*\{\s*\}/;
if (!activityClass.test(activity)) throw new Error('La actividad Android no tiene el formato esperado.');
await writeFile(activityPath, activity.replace(activityClass, `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(MymNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}`));
const gradle = await readFile(gradlePath, 'utf8');
if (!/versionCode\s+1\b/.test(gradle) || !/versionName\s+"1\.0"/.test(gradle) ||
    !gradle.includes('    buildTypes {') || !gradle.includes('        release {')) {
  throw new Error('La configuración Gradle no tiene el formato esperado.');
}
await writeFile(gradlePath, gradle
  .replace(/versionCode\s+1\b/, 'versionCode Integer.parseInt(System.getenv("ANDROID_VERSION_CODE") ?: "1")')
  .replace(/versionName\s+"1\.0"/, 'versionName (System.getenv("ANDROID_VERSION_NAME") ?: "1.0")')
  .replace('    buildTypes {', `    signingConfigs {
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH") ?: "missing-keystore")
            storeType "PKCS12"
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias "mymcampo"
            keyPassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
        }
    }
    buildTypes {`)
  .replace('    buildTypes {', `    buildTypes {
        debug {
            if (System.getenv("ANDROID_TEST_SIGNED") == "true") signingConfig signingConfigs.release
        }`)
  .replace('            minifyEnabled false', '            signingConfig signingConfigs.release\n            minifyEnabled false'));
