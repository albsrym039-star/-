import fs from 'node:fs';
import path from 'node:path';

const androidJavaDir = path.resolve('android/app/src/main/java/com/smartdebtledger/app');
const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');
const pluginSource = path.resolve('android-native/ContactPickerPlugin.java');
const pluginTarget = path.join(androidJavaDir, 'ContactPickerPlugin.java');
const mainActivityPath = path.join(androidJavaDir, 'MainActivity.java');

if (!fs.existsSync(pluginSource)) {
  console.error('Native plugin source not found:', pluginSource);
  process.exit(1);
}

if (!fs.existsSync(androidJavaDir)) {
  console.error('Android project directory not found:', androidJavaDir);
  process.exit(1);
}

// 1. Copy native ContactPickerPlugin.java
fs.copyFileSync(pluginSource, pluginTarget);
console.log('Copied ContactPickerPlugin.java');

// 2. Register plugin inside MainActivity.java before super.onCreate
if (!fs.existsSync(mainActivityPath)) {
  console.error('MainActivity.java not found:', mainActivityPath);
  process.exit(1);
}

let java = fs.readFileSync(mainActivityPath, 'utf8');
if (!java.includes('registerPlugin(ContactPickerPlugin.class)')) {
  if (!java.includes('import android.os.Bundle;')) {
    java = java.replace(
      'import com.getcapacitor.BridgeActivity;',
      'import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;',
    );
  }
  if (/public\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)/.test(java)) {
    java = java.replace(
      'super.onCreate(',
      'registerPlugin(ContactPickerPlugin.class);\n        super.onCreate(',
    );
  } else {
    java = java.replace(
      /public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{[\s\S]*?\}/,
      `public class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(ContactPickerPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n}`,
    );
  }
  fs.writeFileSync(mainActivityPath, java, 'utf8');
  console.log('Registered ContactPickerPlugin in MainActivity.java');
} else {
  console.log('ContactPickerPlugin already registered in MainActivity.java');
}

// Fail loudly if registration did not succeed
const verifyJava = fs.readFileSync(mainActivityPath, 'utf8');
if (!verifyJava.includes('registerPlugin(ContactPickerPlugin.class)')) {
  console.error('ERROR: Failed to register ContactPickerPlugin in MainActivity.java');
  process.exit(1);
}

// 3. Add Android 11+ <queries> visibility for ACTION_PICK contacts
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('vnd.android.cursor.dir/phone_v2')) {
    const queriesEntries = `        <intent>
            <action android:name="android.intent.action.PICK" />
            <data android:mimeType="vnd.android.cursor.dir/phone_v2" />
        </intent>
        <intent>
            <action android:name="android.intent.action.PICK" />
            <data android:mimeType="vnd.android.cursor.dir/contact" />
        </intent>`;
    if (manifest.includes('</queries>')) {
      manifest = manifest.replace('</queries>', `${queriesEntries}\n    </queries>`);
    } else {
      manifest = manifest.replace(
        '</manifest>',
        `    <queries>\n${queriesEntries}\n    </queries>\n</manifest>`,
      );
    }
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('Updated AndroidManifest.xml with contacts picker <queries>');
  } else {
    console.log('AndroidManifest.xml already contains contacts picker <queries>');
  }
}

console.log('Native contacts bridge verified successfully.');
