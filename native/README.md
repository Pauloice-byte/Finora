# Finora native alarm build

The website/PWA uses Web Push for notifications while the browser is closed. A browser push notification is **not a true alarm clock**: the operating system controls its sound and delivery priority.

This project includes Capacitor Local Notifications support in `life-tools.js`. It schedules alarm notifications on Android/iOS after the native wrapper is generated. Android exact-alarm permission and battery settings must be granted on the phone. A true alarm-clock experience with a looping sound, full-screen ringing screen, snooze and stop controls still requires a dedicated native AlarmManager/AlarmKit implementation and device testing; do not advertise this current notification as guaranteed wake-up alarm.

## Generate the Android wrapper

1. Install Node.js LTS and Android Studio.
2. In the project root run `npm install`.
3. Run `npm run cap:prepare` to copy the current website files into `www/`.
4. Run `npx cap add android` (first time only).
5. Run `npm run cap:sync:android` whenever you update the website files.
5. Open `android/` in Android Studio.
6. In `android/app/src/main/AndroidManifest.xml`, add this permission directly under the `<manifest>` element:

   `<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />`

7. Build and install on the target phone. In Android settings, allow Finora to send notifications and allow exact alarms if the OS requests it. On OPPO/ColorOS, also allow background activity/auto-launch and set battery usage to unrestricted where available.
8. Test alarms with the phone locked, app swiped away, after reboot, and with battery saver enabled. Do not rely on Finora as the only wake-up alarm until all tests pass.

For iOS, open the generated iOS project on macOS with Xcode, enable notifications, and test scheduled local notifications on a physical iPhone. iOS does not expose Android-style exact alarm privileges and does not guarantee a full-screen alarm-clock experience.
