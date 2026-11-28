import fs from 'node:fs';
const appPath='app.json';
if (!fs.existsSync(appPath)) throw new Error('Запусти скрипт из корня Artivity рядом с app.json');
const app = JSON.parse(fs.readFileSync(appPath, 'utf8'));
app.expo ??= {};
app.expo.android ??= {};
app.expo.android.permissions ??= [];
const permission = 'android.permission.health.READ_STEPS';
if (!app.expo.android.permissions.includes(permission)) app.expo.android.permissions.push(permission);
app.expo.plugins ??= [];
const pluginName = p => typeof p === 'string' ? p : Array.isArray(p) ? p[0] : '';
if (!app.expo.plugins.some(p => pluginName(p) === 'react-native-health-connect')) {
  app.expo.plugins.push('react-native-health-connect');
}
const buildProperties = app.expo.plugins.find(p => pluginName(p) === 'expo-build-properties');
if (buildProperties) {
  if (typeof buildProperties === 'string') {
    app.expo.plugins = app.expo.plugins.map(p => p === 'expo-build-properties'
      ? ['expo-build-properties', { android: { minSdkVersion: 26 } }] : p);
  } else {
    buildProperties[1] ??= {};
    buildProperties[1].android ??= {};
    buildProperties[1].android.minSdkVersion = Math.max(26, buildProperties[1].android.minSdkVersion ?? 0);
  }
} else {
  app.expo.plugins.push(['expo-build-properties', { android: { minSdkVersion: 26 } }]);
}
app.expo.version = '1.4.0';
fs.writeFileSync(appPath, JSON.stringify(app, null, 2) + '\n');
console.log('app.json: разрешение READ_STEPS, плагины Health Connect, minSdk 26, версия 1.4.0 настроены.');

const easPath='eas.json';
if (fs.existsSync(easPath)) {
  const eas = JSON.parse(fs.readFileSync(easPath, 'utf8'));
  eas.build ??= {};
  eas.build.preview ??= { distribution: 'internal' };
  eas.build.preview.android ??= {};
  eas.build.preview.android.buildType = 'apk';
  eas.build.preview.autoIncrement = true;
  fs.writeFileSync(easPath, JSON.stringify(eas, null, 2) + '\n');
  console.log('eas.json: preview по-прежнему APK, номер сборки увеличивается автоматически.');
}
