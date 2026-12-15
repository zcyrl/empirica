# User IDs and video watermarks

Every account gets a stable public User ID. It is used for support lookup, the
teacher's student list, and the traceability watermark on lesson videos and the
student live classroom.

## Format

```
EMP-STU-7K4Q-9M2X-8A3F
```

- `EMP-` prefix so the ID is recognisable in a support message.
- A level segment naming the account level: `ADM` (admin), `STU` (student),
  `TEA` (teacher) or `THE` (therapist).
- 12 characters from Crockford Base32 (no `I`, `L`, `O` or `U`), grouped 4-4-4.
- 60 bits of the SHA-256 digest, so collisions are negligible for this scale.
- Stored in `users.student_code` with a unique partial index.

## Algorithm

```
suffix = base32(sha256("student:" + users.id))[0..12]
user_id = "EMP-" + level_segment + "-" + suffix grouped 4-4-4
```

`users.id` is a random UUID generated with `crypto.randomUUID()`, so the ID is
stable, unique in practice, and not sequential. The suffix never changes for
an account; when the account's level changes, only the segment is rewritten
(`retitleStudentCode`), so an ID quoted from an old recording still matches by
its suffix. The ID is **not a secret** and is **not an authentication factor**;
it is a label that ties a recording to the account that played it.

The code lives in `functions/api/_student-id.js` and is tested with:

```bash
npm test
```

## Existing accounts

Apply the migration, then backfill any accounts without an ID:

```bash
npm run db:migrate:student-codes:local
npm run db:student-codes:local
npm run db:migrate:user-id-levels:local

# production
npm run db:migrate:student-codes
npm run db:student-codes
npm run db:migrate:user-id-levels
```

The API also assigns the ID lazily on the next login or `/api/auth/me` call —
and retitles it if the level segment is stale — so an account missed above
still gets the current format on first use. Until then the watermark falls
back to the old `Student-xxxxxx` alias.

## Where it appears

- Profile → **User ID** (with a copy button).
- Teacher → **My Students** list.
- Lesson videos: moving label plus a static corner badge with the timestamp.
- Student live classroom: moving label plus a static corner badge.

The watermark is deliberately client-side. A server-side burn-in would require
transcoding every video per student. The goal is deterrence and traceability:
a re-shared recording shows the account ID and the time it was played.

## Privacy

The watermark shows the pseudonymous ID, not the student's name or email. The
ID is never used for login or password recovery. Teachers can match a leaked
recording to a student, and an admin can look up the account by `student_code`.
