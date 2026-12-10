# Settings screen inventory

| Before | Handler, data or state | After |
| --- | --- | --- |
| Back arrow | `navigation.goBack()` | Back arrow |
| Visitor notifications | `updateSetting("visitorNotifications", value)` | Staff Workflow switch |
| Approval reminders | `updateSetting("approvalReminders", value)` | Staff Workflow switch |
| Compact cards | `updateSetting("compactCards", value)` | Staff Workflow switch |
| Mobile dark mode switch | `darkModeEnabled` in device storage | Appearance options with a legacy compatibility value |
| SafePass title and staff preferences summary | Static copy | Header and summary |
| System health | `ApiService.getSystemHealth()`, Syncing / Online / Limited | System health card |
| Enabled staff tools | Number of enabled switches out of three | Staff tools card |
| Loading settings | Spinner and status text | Loading panel |
| Save in progress / failed | Disabled controls and settings error alert | Disabled controls and settings error alert |
| Role access | Admin protection in App navigation | Same route wrapper |

The screen opens no other routes. Its back arrow and platform back navigation remain available.
