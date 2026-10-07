// Creating a Meta campaign is several separate calls (campaign, each ad set, each creative, each ad). The idempotency layer guards the *approval*, but a crash halfway leaves
// real objects on Meta - and a retry must never create them again. This makes each step resumable:
//
//   - the ID is saved the moment Meta returns it, and a saved ID is never created again;
//   - BEFORE each call an "intent" timestamp is saved, so a crash in the gap between "Meta created it" and "we saved its ID" is detectable: on retry we look the object up on Meta
//     (by exact name, under its parent, created since the intent) and adopt it rather than create a twin;
//   - if the lookup is ambiguous, or an earlier attempt may still be running, we stop and say so rather than guess.
const AppError = require('../errors/AppError');

// A request that was sent but never answered could still be running; give it this long before treating it as dead.
const INTENT_SETTLE_MS = 2 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;

const ensureCreated = async ({ row, idField, startedField, label, lookup, create, now = () => new Date() }) => {
  if (row[idField]) return { id: row[idField], reused: true };

  const started = row[startedField];
  if (started) {
    const age = now() - new Date(started);
    if (age < INTENT_SETTLE_MS) {
      throw new AppError(`An earlier attempt to create ${label} on Meta started moments ago and may still be running. Wait a couple of minutes, then approve again.`, 409, 'OPERATION_IN_PROGRESS');
    }
    const since = new Date(started).getTime() - CLOCK_SKEW_MS;
    const found = (await lookup()).filter((o) => new Date(o.created_time).getTime() >= since);
    if (found.length === 1) {
      await row.update({ [idField]: found[0].id });
      return { id: found[0].id, adopted: true };
    }
    if (found.length > 1) {
      throw new AppError(`Meta already has ${found.length} objects for ${label} from an earlier attempt, and which one is right can't be told. Check Meta Ads Manager, delete the extras, then approve again.`, 409, 'AMBIGUOUS_EXISTING_OBJECT');
    }
    // nothing landed on Meta: the earlier request never arrived, so creating now cannot make a duplicate
  }

  await row.update({ [startedField]: now() });
  let id;
  try {
    id = await create();
  } catch (err) {
    // Meta answered with an error, so it did NOT create the object - the intent can be withdrawn. No answer at all (timeout, crash) leaves it in place, because it might have.
    if (err && err.response) await row.update({ [startedField]: null }).catch(() => {});
    throw err;
  }
  await row.update({ [idField]: id });
  return { id, created: true };
};

module.exports = { ensureCreated, INTENT_SETTLE_MS };
