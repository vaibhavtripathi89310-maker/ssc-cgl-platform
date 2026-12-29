import { supabase } from "./supabaseClient";

// ============================================================================
// STORAGE — Supabase-backed replacement for the old localStorage layer.
// Same five function names/signatures as before, so every call site in
// App.jsx (AdminPanel, StudentApp, MockEditorView, SectionManager) works
// unchanged. Callers pass the *entire* mocks array / question section-map on
// every save (that's how the old localStorage version worked too), so each
// save here reconciles the table against what's passed in: upsert what's
// present, delete whatever's no longer there.
// ============================================================================

// Union of every exam's section keys — loadMockQuestions groups rows by
// whatever section_key is actually on them regardless of this list, so this
// only needs to be a safe default shape, not an exhaustive source of truth
// (see EXAMS in App.jsx for that).
const SECTION_KEYS = [
  "gi_reasoning", "general_awareness", "quant_aptitude", "english_comprehension",
  "mains_maths", "mains_reasoning", "mains_english", "mains_ga", "mains_computer",
  "quant", "verbal", "data_insights",
  "xat_valr", "xat_dm", "xat_qadi",
  "xgmt_qa", "xgmt_valr", "xgmt_di", "xgmt_eqga",
];

// XAT questions can carry a shared passage / caselet / data set. The questions
// table has no dedicated column for it, so (to avoid a database change) it is
// stored inside `text` as  <passage> + PASSAGE_SEP + <question>  and split
// apart again when loading. Questions without a passage are stored unchanged.
const PASSAGE_SEP = "\n\n[[QUESTION]]\n\n";
// A question's image (a URL, or a small embedded image — see questionImages.js)
// travels the same way, in front of everything else:
//   [[IMAGE]]<src>[[/IMAGE]]<passage + question as above>
const IMAGE_OPEN = "[[IMAGE]]";
const IMAGE_CLOSE = "[[/IMAGE]]";
const packImage = (image, text) => (image ? IMAGE_OPEN + image + IMAGE_CLOSE : "") + (text || "");
function splitImage(raw) {
  if (typeof raw !== "string" || !raw.startsWith(IMAGE_OPEN)) return { text: raw };
  const end = raw.indexOf(IMAGE_CLOSE);
  if (end < 0) return { text: raw };
  return { image: raw.slice(IMAGE_OPEN.length, end), text: raw.slice(end + IMAGE_CLOSE.length) };
}
const packText = (q) => packImage(q.image, q.passage ? q.passage + PASSAGE_SEP + q.text : q.text);
function unpackText(raw) {
  const out = splitImage(raw);
  const i = typeof out.text === "string" ? out.text.indexOf(PASSAGE_SEP) : -1;
  if (i < 0) return out;
  return { ...out, passage: out.text.slice(0, i), text: out.text.slice(i + PASSAGE_SEP.length) };
}
// The explanation column carries its own optional image the same way.
const packExplanation = (q) => packImage(q.explanationImage, q.explanation);
function unpackExplanation(raw) {
  const { image, text } = splitImage(raw);
  return { ...(image ? { explanationImage: image } : {}), explanation: text };
}
const emptySectionMap = () => Object.fromEntries(SECTION_KEYS.map((k) => [k, []]));

function mockToRow(m) {
  return {
    id: m.id,
    mock_number: m.mockNumber,
    title: m.title,
    description: m.description || "",
    instructions: m.instructions || "",
    duration: m.duration,
    total_marks: m.totalMarks,
    negative_marking: m.negativeMarking,
    status: m.status,
    mock_type: m.mockType,
    exam: m.exam || "ssc_cgl",
    sectional_key: m.sectionalKey ?? null,
    sectional_question_count: m.sectionalQuestionCount ?? null,
    video_url: m.videoUrl ?? null,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  };
}

function rowToMock(r) {
  return {
    id: r.id,
    mockNumber: r.mock_number,
    title: r.title,
    description: r.description || "",
    instructions: r.instructions || "",
    duration: r.duration,
    totalMarks: r.total_marks,
    negativeMarking: r.negative_marking,
    status: r.status,
    mockType: r.mock_type,
    exam: r.exam || "ssc_cgl",
    sectionalKey: r.sectional_key,
    sectionalQuestionCount: r.sectional_question_count,
    videoUrl: r.video_url ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function loadMocksIndex() {
  const { data, error } = await supabase.from("mocks").select("*");
  if (error) throw error;
  return (data || []).map(rowToMock);
}

export async function saveMocksIndex(list) {
  const { data: existingRows, error: fetchErr } = await supabase.from("mocks").select("id");
  if (fetchErr) throw fetchErr;
  const existingIds = new Set((existingRows || []).map((r) => r.id));
  const newIds = new Set(list.map((m) => m.id));

  const idsToDelete = [...existingIds].filter((id) => !newIds.has(id));
  if (idsToDelete.length > 0) {
    const { error: delErr } = await supabase.from("mocks").delete().in("id", idsToDelete);
    if (delErr) throw delErr;
  }

  if (list.length > 0) {
    const { error: upsertErr } = await supabase.from("mocks").upsert(list.map(mockToRow));
    if (upsertErr) throw upsertErr;
  }
}

export async function loadMockQuestions(mockId) {
  const { data, error } = await supabase
    .from("questions")
    .select("*")
    .eq("mock_id", mockId)
    .order("section_key", { ascending: true })
    .order("position", { ascending: true });
  if (error) throw error;

  const map = emptySectionMap();
  for (const r of data || []) {
    if (!map[r.section_key]) map[r.section_key] = [];
    map[r.section_key].push({
      id: r.id,
      ...unpackText(r.text),
      options: r.options,
      answer: r.answer,
      ...unpackExplanation(r.explanation),
      difficulty: r.difficulty,
      topic: r.topic ?? null,
    });
  }
  return map;
}

export async function saveMockQuestions(mockId, data) {
  const { data: existingRows, error: fetchErr } = await supabase
    .from("questions")
    .select("id")
    .eq("mock_id", mockId);
  if (fetchErr) throw fetchErr;
  const existingIds = new Set((existingRows || []).map((r) => r.id));

  const newRows = [];
  const newIds = new Set();
  for (const [sectionKey, list] of Object.entries(data)) {
    (list || []).forEach((q, i) => {
      newIds.add(q.id);
      newRows.push({
        id: q.id,
        mock_id: mockId,
        section_key: sectionKey,
        position: i,
        text: packText(q),
        options: q.options,
        answer: q.answer,
        explanation: packExplanation(q),
        difficulty: q.difficulty,
        topic: q.topic ?? null,
      });
    });
  }

  const idsToDelete = [...existingIds].filter((id) => !newIds.has(id));
  if (idsToDelete.length > 0) {
    const { error: delErr } = await supabase.from("questions").delete().eq("mock_id", mockId).in("id", idsToDelete);
    if (delErr) throw delErr;
  }

  if (newRows.length > 0) {
    const { error: upsertErr } = await supabase.from("questions").upsert(newRows, { onConflict: "mock_id,id" });
    if (upsertErr) throw upsertErr;
  }
}

export async function deleteMockQuestions(mockId) {
  const { error } = await supabase.from("questions").delete().eq("mock_id", mockId);
  if (error) throw error;
}

// ============================================================================
// ATTEMPT HISTORY — anonymous, per-device (see src/lib/device.js). Powers
// rank/percentile, "your progress over time", and cross-mock weak-topic
// aggregation. No personal info involved: device_id is just a random id
// generated in the browser, never tied to a name/phone/email.
// ============================================================================
export async function saveAttempt(attempt) {
  const { error } = await supabase.from("attempts").insert({
    id: attempt.id,
    device_id: attempt.deviceId,
    // Nullable — only present once student logins exist. Kept alongside
    // device_id rather than replacing it: device_id still drives My
    // Progress/leaderboard everywhere else, user_id exists purely so the
    // free-mock-count gate can count a student's distinct attempts by real
    // identity instead of by device (which resets if they clear storage or
    // switch browsers).
    user_id: attempt.userId || null,
    mock_id: attempt.mockId,
    score: attempt.score,
    correct: attempt.correct,
    incorrect: attempt.incorrect,
    skipped: attempt.skipped,
    total_time: attempt.totalTime,
    topic_breakdown: attempt.topicBreakdown,
    answers: attempt.answers,
    time_spent: attempt.timeSpent,
  });
  if (error) throw error;
}

// Every DISTINCT mock id this signed-in student has ever attempted — the
// free-tier gate ("3 free mocks, then phone number required") counts
// distinct mocks, not attempts, so retaking an already-attempted mock never
// counts against the limit and is never re-blocked.
export async function loadDistinctMockIdsTakenByUser(userId) {
  const { data, error } = await supabase.from("attempts").select("mock_id").eq("user_id", userId);
  if (error) throw error;
  return [...new Set((data || []).map((r) => r.mock_id))];
}

export async function loadAttemptById(id) {
  const { data, error } = await supabase.from("attempts").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id,
    deviceId: data.device_id,
    mockId: data.mock_id,
    score: data.score,
    correct: data.correct,
    incorrect: data.incorrect,
    skipped: data.skipped,
    totalTime: data.total_time,
    topicBreakdown: data.topic_breakdown || [],
    answers: data.answers || {},
    timeSpent: data.time_spent || {},
    createdAt: data.created_at,
  };
}

// Every attempt's id+score for a mock, sorted best-first — powers both
// percentile ("better than X% of students") and the top-scores leaderboard
// from one query. RLS only exposes attempts for published mocks, same as
// questions.
export async function loadMockScores(mockId) {
  const { data, error } = await supabase
    .from("attempts")
    .select("id, score, user_id")
    .eq("mock_id", mockId)
    .order("score", { ascending: false });
  if (error) throw error;
  return (data || []).map((r) => ({ id: r.id, score: r.score, userId: r.user_id }));
}

// Admin analytics — unique devices / total attempts / per-mock breakdown,
// optionally bounded by a date range (either end may be omitted for an
// open-ended range). Pulls raw rows and lets the admin screen aggregate
// client-side, same approach as everywhere else in this app — attempt
// volume is small enough that this is never going to be a real cost.
export async function loadAttemptsInRange({ from, to } = {}) {
  let query = supabase.from("attempts").select("*");
  if (from) query = query.gte("created_at", `${from}T00:00:00.000Z`);
  if (to) query = query.lte("created_at", `${to}T23:59:59.999Z`);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((r) => ({
    id: r.id,
    deviceId: r.device_id,
    mockId: r.mock_id,
    score: r.score,
    correct: r.correct,
    incorrect: r.incorrect,
    skipped: r.skipped,
    totalTime: r.total_time,
    topicBreakdown: r.topic_breakdown || [],
    answers: r.answers || {},
    createdAt: r.created_at,
  }));
}

// Everything a signed-in student has attempted, on any device, plus attempts
// made on this device before accounts existed (those have no user_id).
export async function loadStudentAttempts(userId, deviceId) {
  if (!userId) return loadDeviceAttempts(deviceId);
  const { data, error } = await supabase
    .from("attempts")
    .select("*")
    .or(`user_id.eq.${userId},and(user_id.is.null,device_id.eq.${deviceId})`)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []).map(mapAttemptRow);
}

export async function loadDeviceAttempts(deviceId) {
  const { data, error } = await supabase
    .from("attempts")
    .select("*")
    .eq("device_id", deviceId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []).map(mapAttemptRow);
}
const mapAttemptRow = (r) => ({
  id: r.id,
  mockId: r.mock_id,
  score: r.score,
  correct: r.correct,
  incorrect: r.incorrect,
  skipped: r.skipped,
  totalTime: r.total_time,
  topicBreakdown: r.topic_breakdown || [],
  // Per-question answers/timing — needed for My Progress's silly-mistake
  // heuristic (wrong answer + unusually fast time on that question).
  answers: r.answers || {},
  timeSpent: r.time_spent || {},
  createdAt: r.created_at,
});

// Pulls real questions tagged with any of the given topics, for the
// "practice your weak topics" mode — RLS already restricts this to
// questions belonging to published mocks, same guarantee as everywhere else
// a student reads questions.
export async function loadQuestionsByTopics(topics, limit = 20) {
  if (!topics || topics.length === 0) return [];
  const { data, error } = await supabase.from("questions").select("*").in("topic", topics).limit(limit);
  if (error) throw error;
  return (data || []).map((r) => ({
    id: r.id,
    ...unpackText(r.text),
    options: r.options,
    answer: r.answer,
    ...unpackExplanation(r.explanation),
    difficulty: r.difficulty,
    topic: r.topic ?? null,
  }));
}

// ============================================================================
// CUTOFFS — admin-entered historical SSC CGL cutoff scores, shown against a
// student's Full Mock score. Simple CRUD (a handful of rows at most), unlike
// mocks/questions there's no "whole list" reconciliation here.
// ============================================================================
export async function loadCutoffs() {
  const { data, error } = await supabase.from("cutoffs").select("*").order("year", { ascending: false });
  if (error) throw error;
  return (data || []).map((r) => ({ id: r.id, year: r.year, cutoff: r.cutoff }));
}

export async function addCutoff(cutoff) {
  const { error } = await supabase.from("cutoffs").insert({ id: cutoff.id, year: cutoff.year, cutoff: cutoff.cutoff });
  if (error) throw error;
}

export async function deleteCutoff(id) {
  const { error } = await supabase.from("cutoffs").delete().eq("id", id);
  if (error) throw error;
}

// ============================================================================
// CHALLENGES — async "challenge a friend": one attempt creates a shareable
// link, whoever opens it takes the same mock, and once both are done either
// side can view a full side-by-side answer sheet. No login involved — "who
// am I in this challenge" is worked out by matching this device's id against
// the device_id on the creator/opponent attempt rows.
// ============================================================================
export async function createChallenge({ id, mockId, creatorAttemptId }) {
  const { error } = await supabase.from("challenges").insert({ id, mock_id: mockId, creator_attempt_id: creatorAttemptId });
  if (error) throw error;
}

export async function loadChallenge(id) {
  const { data, error } = await supabase.from("challenges").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id,
    mockId: data.mock_id,
    creatorAttemptId: data.creator_attempt_id,
    opponentAttemptId: data.opponent_attempt_id,
    creatorReaction: data.creator_reaction,
    opponentReaction: data.opponent_reaction,
  };
}

// Only succeeds if nobody has claimed the opponent slot yet — guards against
// two different people opening the same link and both trying to accept it.
export async function claimOpponentSlot(challengeId, attemptId) {
  const { data, error } = await supabase
    .from("challenges")
    .update({ opponent_attempt_id: attemptId })
    .eq("id", challengeId)
    .is("opponent_attempt_id", null)
    .select("id");
  if (error) throw error;
  return (data || []).length > 0;
}

export async function setChallengeReaction(challengeId, role, reaction) {
  const column = role === "creator" ? "creator_reaction" : "opponent_reaction";
  const { error } = await supabase.from("challenges").update({ [column]: reaction }).eq("id", challengeId);
  if (error) throw error;
}

// ============================================================================
// PRACTICE GROUND — a standalone question bank per exam/topic/difficulty,
// uploaded by admin independently of any mock (no mock_id, no timer, no
// fixed question count). Not to be confused with loadQuestionsByTopics
// above, which powers the older "practice your weak topics" feature by
// reusing questions that already belong to a published mock — this is a
// separate table admin fills in on purpose, specifically for open-ended
// per-topic drilling at a chosen difficulty.
// ============================================================================

// Minimal columns only — this powers the topic/difficulty picker screen,
// which just needs counts, not full question bodies. Aggregated client-side
// for the same reason loadAttemptsInRange does: the row count here is never
// going to be large enough to matter. Scoped to one section at a time (the
// student picks a section — Quant/Reasoning/English/GA — before ever
// seeing a topic), same as the admin upload flow.
export async function loadPracticeTopicSummary(exam, section) {
  const { data, error } = await supabase
    .from("practice_questions")
    .select("topic, difficulty")
    .eq("exam", exam)
    .eq("section", section);
  if (error) throw error;
  const byTopic = {};
  for (const r of data || []) {
    if (!byTopic[r.topic]) byTopic[r.topic] = { topic: r.topic, Easy: 0, Medium: 0, Hard: 0 };
    if (byTopic[r.topic][r.difficulty] !== undefined) byTopic[r.topic][r.difficulty] += 1;
  }
  return Object.values(byTopic).sort((a, b) => a.topic.localeCompare(b.topic));
}

export async function loadPracticeQuestions(exam, section, topic, difficulty) {
  const { data, error } = await supabase
    .from("practice_questions")
    .select("*")
    .eq("exam", exam)
    .eq("section", section)
    .eq("topic", topic)
    .eq("difficulty", difficulty);
  if (error) throw error;
  return (data || []).map((r) => ({
    id: r.id,
    text: r.text,
    options: r.options,
    answer: r.answer,
    explanation: r.explanation,
    topic: r.topic,
    difficulty: r.difficulty,
  }));
}

// Admin's full browsable list for one exam+section (all topics/difficulties
// within it) — used by the Practice Bank management table, not the student picker.
export async function loadAllPracticeQuestions(exam, section) {
  const { data, error } = await supabase
    .from("practice_questions")
    .select("*")
    .eq("exam", exam)
    .eq("section", section)
    .order("topic");
  if (error) throw error;
  return (data || []).map((r) => ({
    id: r.id,
    text: r.text,
    options: r.options,
    answer: r.answer,
    explanation: r.explanation,
    topic: r.topic,
    difficulty: r.difficulty,
  }));
}

// Always an upsert, never a fixed-size "replace" — unlike a mock section,
// the practice bank has no capacity limit, so a question with an id already
// present just updates in place and anything new is added alongside it.
export async function savePracticeQuestions(exam, section, questions) {
  const rows = questions.map((q) => ({
    id: q.id,
    exam,
    section,
    topic: q.topic,
    difficulty: q.difficulty,
    text: q.text,
    options: q.options,
    answer: q.answer,
    explanation: q.explanation,
  }));
  const { error } = await supabase.from("practice_questions").upsert(rows);
  if (error) throw error;
}

// Is this signed-in user THE admin, not just "someone with a valid
// session"? Needed because student accounts now also produce valid Supabase
// sessions (Google sign-in) — being authenticated stopped meaning "is the
// admin" the moment students got real logins too. RLS on `admins` only ever
// lets a user see their own row (or nothing, if they're not in it), so this
// is safe to call from the client with no other credential involved.
export async function checkIsAdmin(userId) {
  const { data, error } = await supabase.from("admins").select("id").eq("id", userId).maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function deletePracticeQuestion(id) {
  const { error } = await supabase.from("practice_questions").delete().eq("id", id);
  if (error) throw error;
}

// Bulk variant for the admin's "select several, delete them all" flow — one
// round trip instead of one delete per question.
export async function deletePracticeQuestions(ids) {
  const { error } = await supabase.from("practice_questions").delete().in("id", ids);
  if (error) throw error;
}

// A single global on/off switch for whether the Practice Ground card shows
// up on the student side at all — stored server-side (not localStorage) so
// toggling it actually controls what every student sees, not just this
// browser. Defaults to hidden (false) if the row doesn't exist yet, which is
// the safe default before admin has uploaded/reviewed any practice content.
export async function loadPracticeGroundEnabled() {
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", "practice_ground_enabled").maybeSingle();
  if (error) throw error;
  return data?.value === true;
}

export async function setPracticeGroundEnabled(enabled) {
  const { error } = await supabase.from("app_settings").upsert({ key: "practice_ground_enabled", value: enabled });
  if (error) throw error;
}

// Same pattern, for whether GMAT/SNAP show up as exam choices at all —
// SSC CGL is always shown regardless of this switch. Defaults to hidden
// (false) so a fresh deploy stays SSC-CGL-only until the admin deliberately
// turns the other two on.
export async function loadGmatSnapEnabled() {
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", "gmat_snap_enabled").maybeSingle();
  if (error) throw error;
  return data?.value === true;
}

export async function setGmatSnapEnabled(enabled) {
  const { error } = await supabase.from("app_settings").upsert({ key: "gmat_snap_enabled", value: enabled });
  if (error) throw error;
}

// ============================================================================
// STUDENT PROFILES — one row per real (Google-authenticated) student
// account: email (always present, from the OAuth sign-in itself) and phone
// number (initially null — collected once the student hits the free-tier
// gate). RLS: a student can only read/write their own row; admin can read
// every row (that's the whole point — a single "Leads" list of everyone
// who's signed up and what phone numbers they've given).
// ============================================================================
export async function loadStudentProfile(userId) {
  const { data, error } = await supabase.from("student_profiles").select("*").eq("id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { id: data.id, email: data.email, phoneNumber: data.phone_number, createdAt: data.created_at };
}

// Idempotent — safe to call on every sign-in. Only ever creates the row if
// it's missing; never overwrites an existing phone number with null.
export async function ensureStudentProfile(userId, email) {
  const existing = await loadStudentProfile(userId);
  if (existing) return existing;
  const { error } = await supabase.from("student_profiles").insert({ id: userId, email });
  if (error) throw error;
  return { id: userId, email, phoneNumber: null, createdAt: null };
}

export async function saveStudentPhoneNumber(userId, phoneNumber) {
  const { error } = await supabase.from("student_profiles").update({ phone_number: phoneNumber }).eq("id", userId);
  if (error) throw error;
}

// Admin's "Leads" list — every student who has ever signed up, and whichever
// phone number (if any) they've given. RLS only lets the admin account
// actually see every row; a student calling this would just get their own.
export async function loadAllStudentProfiles() {
  const { data, error } = await supabase.from("student_profiles").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map((r) => ({ id: r.id, email: r.email, phoneNumber: r.phone_number, createdAt: r.created_at }));
}

// ============================================================================
// USERNAMES — deliberately a separate table from student_profiles, not just
// another column on it. The leaderboard needs every signed-in student to be
// able to read OTHER students' display names, but student_profiles (email,
// phone) must never be readable by anyone but its owner + admin. Splitting
// the public-facing name into its own table with its own "anyone signed in
// can read" policy means that broader read access can never accidentally
// expose email/phone through the same door.
// ============================================================================
export async function loadUsername(userId) {
  const { data, error } = await supabase.from("usernames").select("username").eq("id", userId).maybeSingle();
  if (error) throw error;
  return data?.username || null;
}

// Idempotent — defaults to the part of the email before "@" the first time
// this runs for a student, and never overwrites a username they've already
// chosen for themselves.
export async function ensureUsername(userId, email) {
  const existing = await loadUsername(userId);
  if (existing) return existing;
  const fallback = (email || "student").split("@")[0];
  const { error } = await supabase.from("usernames").upsert({ id: userId, username: fallback });
  if (error) throw error;
  return fallback;
}

export async function saveUsername(userId, username) {
  const { error } = await supabase
    .from("usernames")
    .upsert({ id: userId, username, updated_at: new Date().toISOString() });
  if (error) throw error;
}

// Batch lookup for the leaderboard — one entry per user_id that has a
// username; an id with no row (an anonymous, pre-account attempt) just
// won't have a key, and callers fall back to showing no name for that row.
export async function loadUsernamesByIds(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return {};
  const { data, error } = await supabase.from("usernames").select("id, username").in("id", ids);
  if (error) throw error;
  const map = {};
  (data || []).forEach((r) => {
    map[r.id] = r.username;
  });
  return map;
}
