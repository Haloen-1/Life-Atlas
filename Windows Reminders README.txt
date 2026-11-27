Life Atlas Windows journal reminders

Inside Life Atlas: Schedule > Journal > Reminders.
Alternatively, use the Workspace button at the bottom-left > Permissions.
Choose Bedtime or Wake-up. Each channel has its own time and repeat schedule.
The export contains both saved schedules; save each channel before exporting.

Bedtime notification clicks open a quiet journal. Wake-up clicks open a separate
time entry for the previous night. Normal app navigation keeps the usual journal.
Workspace > Settings > Quiet journal from reminders controls the bedtime view.

First-time setup (or updating the schedule):
1. Choose the time, recurrence, and Laptop app or Website destination.
2. Open "Closed-app reminder setup" and select Export Windows schedule.
   This exports only the schedule and app address, not your journal entries.
3. Download the reminder installer ZIP and extract it.
4. Double-click Install Life Atlas Reminders.cmd in the extracted folder.
   Choose the schedule JSON you just exported.

To test: click Test Windows banner in Life Atlas's reminder settings.
Allow Windows to open the Life Atlas reminder helper if prompted.
This requires the updated Windows companion. Test browser reminder is separate
and works only with the app open.

If no banner appears:
Open Windows Settings > System > Notifications.
Turn off Do not disturb, or add Life Atlas to Set priority notifications.
Scroll to Life Atlas and click its NAME (not its switch).
Enable Show notification banners. Windows controls the styling and sounds.

The installer adds per-user Windows scheduled tasks for the configured reminders, a Start Menu shortcut,
and fixed journal-opening and test-banner protocols. It stores only schedule
and helper files under LocalAppData\Life Atlas Reminders. It does not read
journal entries or change browser storage. No administrator account is needed.

The task runs at the chosen time and checks the recurrence. It can catch up
when you sign in or the task resumes later that day. You must be signed into
Windows; it cannot display a banner while the computer is shut down.

Optional command-line uninstall (not needed for normal use):
& "$env:LOCALAPPDATA\Life Atlas Reminders\windows-reminders.ps1" -Remove
This removes the task, protocols, and shortcut. Your app data is unchanged.
