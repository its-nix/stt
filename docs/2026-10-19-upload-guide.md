# Recording and upload guide

Added a help button beside upload, opening a native modal guide in Hebrew.
iPhone instructions cover recording, naming, Share, optional Rendered M4A export,
Save to Files, choosing a remembered location/folder, and selecting that same file
through the portal. Clarifies that export saves a copy, retaining the original.
Samsung instructions cover recording/saving and My Files storage paths. Shared
steps cover project selection/creation, meeting title, file picker, uninterrupted
upload, recovery with the original file, server-side processing and result review.

Verified against Apple recording/sharing/copy documentation and Samsung's official
recording guide on 2026-10-19. Manufacturer links are also in the guide. Device and
OS-dependent labels are explicitly qualified. This does not claim an actual
iPhone file-picker end-to-end test.

Checks: JavaScript syntax and unique HTML IDs; live browser opens the guide,
expands Samsung steps, and Escape closes it and returns focus to its launcher.
No backend or inference changes; no recordings were uploaded, changed or deleted.
Only portal rebuilt. Source backup:
`/opt/nix-stt-upload/upload-guide-backup-1792421257770.tar.gz`.

Sources:
- https://support.apple.com/guide/iphone/make-a-recording-iph4d2a39a3b/ios
- https://support.apple.com/en-gb/guide/iphone/iph3d6dc359/26/ios/26
- https://support.apple.com/en-us/108306
- https://www.samsung.com/sg/support/mobile-devices/how-to-record-play-back-and-share-voice-recordings-on-your-samsung-galaxy-phone/
