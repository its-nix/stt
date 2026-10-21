# Discord recording for NIX STT

Research checked 2026-10-21. Primary sources only. No bot was installed, no
recording uploaded to a new provider, and no live Discord test was performed.

## Decision

The user confirmed on 2026-10-21 that meetings are mainly in the same room.
Therefore retain phone recording/upload as the current default; do not install a
Discord bot or change the team's workflow for this pilot.

Add Discord as an **optional recording source for remote meetings**, after a
short practical pilot. Keep native phone recording/upload for meetings in one
room. Do not replace the transcription/summary pipeline or add CEO/CTO agents to
solve recording. The user's screenshot describes an integration architecture;
it is not a ready-to-install recording product or evidence of Hebrew STT quality.

The main potential improvement is one synchronized audio track per participant.
Craig explicitly offers this, with a free six-hour recording limit and seven-day
retention; its published limits do not depend on speaker count. This covers the
team's 6–7-person, 1–2-hour requirement on paper. Craig provides FLAC/AAC exports.
These facts are provider documentation, not our own reliability measurements.
[Craig](https://craig.chat/)

**Engineering inference:** this helps speaker separation only when participants
have separate audio capture. A laptop or phone shared by everyone in one room
still sends the room's mixed sound in one user's track. Giving every person an
open phone in that room can add echo/crosstalk; that is not a recommended default.
Better microphone placement or a conference microphone addresses that capture
problem more directly. Account-to-track association identifies an account, not
biometric proof of who spoke.

## Lowest-cost practical route

Craig's basic recording is free. A user joins a voice channel and invokes `/join`;
recording links arrive via DM and can be recovered with `/recordings`. Access roles
can control who starts recordings. Automatic cloud export is a supporter feature;
built-in transcription requires Tier 3. Do not describe a completely automated,
free Discord-to-NIX workflow as already available.
[Getting started](https://craig.chat/get-started/)

For the pilot: use a short remote Hebrew/English meeting with each person on
headphones and their own microphone. Include normal dialogue, overlapping speech,
join/leave events, names and technical terms. Download before retention expires;
keep the separate tracks. Compare against a normal phone recording on missing
speech, overlap, transcription errors and effort. Only then test a full-length
meeting. Preserve a local backup during the first trials.

The current NIX upload accepts an audio file, not a multitrack ZIP/session.
Uploading a mixed export can test convenience but loses track identity in the
current worker. Retaining the full benefit needs a deliberate importer that
transcribes tracks separately, preserves common time offsets and merges their
segments into one meeting. This must be tested before promising named speakers.

## Optional higher-quality capture

Craig also documents a browser webapp: `/webapp on`, start `/join`, share the
recording's web link, and participants enter a name. It contributes additional
tracks to the same recording while bypassing Discord voice processing. The docs
describe 128-kbit Opus and synchronization; lossless FLAC is a Tier 3 feature.
These are promising provider claims, not a guarantee of quality on the team's
iPhones/Samsung devices. Test microphone permissions, backgrounding/screen lock,
reconnect and download behavior on actual devices before adopting it.
[Craig Webapp](https://docs.craig.chat/features/webapp/)

## Why not a custom Discord receiver first

Discord voice uses a separate voice WebSocket and UDP media connection. DAVE E2EE
is a current requirement for regular voice calls, with session/key transitions and
per-sender frame decryption. A custom receiver must maintain those protocols, not
only receive ordinary webhook events.
[Discord voice documentation](https://docs.discord.com/developers/topics/voice-connections)

Craig's current upstream bot manifest includes `@snazzah/davey` and a pinned
Dysnomia dependency. That confirms a maintained DAVE-aware implementation path;
it does **not** establish perfect live reception or compatibility of an old copied
bot tutorial. Self-hosting remains an engineering/operations task, and the same
small VPS is already doing CPU-heavy inference.
[Craig bot manifest](https://raw.githubusercontent.com/CraigChat/craig/master/apps/bot/package.json)

Discord's incoming webhooks post messages to channels; voice capture is handled
by the separate voice protocol. Therefore the screenshot's thin service could
route completion/status messages, but a webhook alone is not a call recorder.
[Discord webhooks](https://docs.discord.com/developers/resources/webhook)

## Boundaries and open checks

- Hosted Craig introduces another recording processor. Its privacy policy says
  starting a recording permits Craig and, where necessary, maintainers to access
  the audio; Discord E2EE does not mean an invited recording endpoint cannot
  decrypt what it records. Review this with the team before a real meeting.
  [Craig privacy](https://craig.chat/privacy/)
- No verified Hebrew-English transcription benchmark for Craig's paid STT was
  established. Keep NIX's local transcription for the free pilot.
- Capture improvements do not repair NIX's summary-generation failures. That is a
  separate downstream reliability issue and must be fixed on the saved recordings.
- The screenshot's Todoist/GitHub routing is not required for recording. It does
  not override the user's earlier choice to stop automatic follow-up extraction.
- Needed before setup: whether meetings are remote or mainly in one room; which
  team Discord server/channel exists; who can authorize inviting a recorder.
