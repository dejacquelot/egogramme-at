const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const ts = require("typescript");

// Only these pure domain modules are transpiled; no browser or server code runs.
const allowed = new Set(["apel-session.ts", "scout-session.ts", "scout-results.ts", "egogram-scoring.ts", "question-mapping.ts", "equipe-workshop.ts", "famille-workshop.ts", "ego-states.ts"]);
require.extensions[".ts"] = (module, filename) => {
  assert.ok(allowed.has(path.basename(filename)), `Unexpected module: ${filename}`);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
};
const {
  newApelSession,
  newApelMember,
  apelSessionSchema,
  apelAnalysisSchema,
  apelScores,
  apelAverage,
  nextApelQuestion,
  continueApelPause,
} = require("../src/lib/apel-session.ts");
const { QUESTION_MAPPING } = require("../src/lib/question-mapping.ts");
const {newScoutSession, scoutChiefs, scoutSessionSchema} = require("../src/lib/scout-session.ts");
const {scoutResults, chiefMean} = require("../src/lib/scout-results.ts");
const {newEquipeSession, buildEquipePrompt, EQUIPE_STORAGE_KEY} = require("../src/lib/equipe-workshop.ts");

test("family workshop accepts a blended household and sends no individual data for the debrief", () => {
  const {newFamilySession, familyBriefSchema} = require("../src/lib/famille-workshop.ts");
  const s = newFamilySession();
  assert.deepEqual(s.members.filter(m => m.present).map(m => m.role), ["Père", "Mère", "Enfant 1", "Enfant 2", "Enfant 3"]);
  for (const role of ["Belle-mère", "Beau-père", "Enfant"]) s.members.push({...newApelMember(role, role), present:true});
  s.members[2].present = false;
  const present = s.members.filter(m => m.present);
  present.forEach(m => { m.name = m.id; m.answers.fill(true); });
  Object.assign(s, {step:"reports", consent:true, cur:59, completedAt:new Date().toISOString()});
  assert.ok(apelSessionSchema.safeParse(s).success);
  const body = {consent:true, average:apelAverage(present)};
  assert.ok(familyBriefSchema.safeParse(body).success);
  assert.equal(familyBriefSchema.safeParse({...body, members:present}).success, false);
  assert.equal(familyBriefSchema.safeParse({...body, consent:false}).success, false);
});

test("professional workshop starts with three selected members and supports additions and recovery", () => {
  let s = newEquipeSession();
  assert.equal(s.members.length, 3);
  assert.equal(s.members.filter(m => m.present).length, 3);
  assert.notEqual(EQUIPE_STORAGE_KEY, require("../src/lib/apel-session.ts").APEL_STORAGE_KEY);
  s.members.push({...newApelMember("Développeur", "added"), present:true});
  s.members[2].present = false;
  s.members.forEach(m => { m.name = m.id; });
  s.consent = true;
  s.step = "test";
  for (let i = 0; i < 60; i++) {
    s.members.filter(m => m.present).forEach(m => { m.answers[i] = true; });
    s = nextApelQuestion(s);
    if (s.step === "pause") s = continueApelPause(s);
  }
  assert.equal(s.step, "reports");
  assert.deepEqual(apelSessionSchema.parse(JSON.parse(JSON.stringify(s))), s);
  const members = s.members.filter(m => m.present);
  assert.equal(apelAverage(members).A, 10);
  for (const mode of ["individual", "collective"]) {
    const body = apelAnalysisSchema.parse({mode, workshop:"equipe", consent:true, members:mode === "individual" ? members.slice(0,1) : members});
    const prompt = buildEquipePrompt(mode, body.members);
    assert.match(prompt.system, /équipe de travail/);
    assert.match(prompt.system, /pas un diagnostic/);
    assert.doesNotMatch(prompt.system, /Tu es psychiatre/);
    assert.match(prompt.user, /Parent Nourricier/);
    assert.match(prompt.user, mode === "individual" ? /Pistes de développement et coaching/ : /Points de vigilance individuels/);
    assert.ok(!prompt.user.includes(s.members[2].name));
  }
});

test("admin scout scores require opt-in and completion and exclude absentees and report text", () => {
  const s = newScoutSession();
  s.members.forEach((m, i) => {
    m.present = [0,1,4].includes(i);
    m.answers.fill(i !== 0); m.name = `Prénom ${i}`; m.report = "Privé";
  });
  s.consent = true; s.completedAt = new Date().toISOString(); s.step = "reports";
  assert.throws(() => scoutResults(s));
  s.scoutAdminId = "12ded389-bd17-4aa3-926f-12edbdca8915";
  const r = scoutResults(s);
  assert.deepEqual(r.members.map(m => m.name), ["Prénom 0","Prénom 1","Prénom 4"]);
  assert.deepEqual(Object.keys(r.members[0]).sort(), ["name","role","scores"]);
  assert.equal(chiefMean(r.members,"A"),5);
  s.members[0].answers[0] = null;
  assert.throws(() => scoutResults(s));
});

test("scout workshop: only attending chiefs contribute to the collective", () => {
  const s = newScoutSession();
  assert.equal(s.members.filter(m => m.role === "Parent" && !m.present).length, 4);
  assert.equal(s.members.filter(m => m.present).length, 4);
  assert.equal(scoutChiefs(s.members).length, 4);
  s.members[4].present = true;
  s.members[0].present = false;
  assert.equal(scoutChiefs(s.members).length, 3);
  s.step = "test"; s.consent = true;
  s.members.forEach(m => { m.name = m.id; });
  assert.ok(scoutSessionSchema.safeParse(s).success);
  s.members[1].role = s.members[2].role = "Parent";
  assert.equal(scoutSessionSchema.safeParse(s).success, false);
  const members = ["Chef","Parent"].map(role => ({name:role, role, answers:Array(60).fill(true)}));
  assert.equal(apelAnalysisSchema.safeParse({mode:"collective", workshop:"scout",consent:true,members}).success,false);
  assert.ok(apelAnalysisSchema.safeParse({mode:"individual", workshop:"scout",consent:true,members:members.slice(1)}).success);
});

function started() {
  const s = newApelSession();
  s.step = "test";
  s.consent = true;
  s.members[0].present = s.members[1].present = true;
  s.members[0].name = "Sophie";
  s.members[1].name = "Marc";
  return s;
}

test("six roles, no invented participants, isolated 60-answer arrays", () => {
  const s = newApelSession();
  assert.equal(s.members.length, 6);
  assert.ok(s.members.every((m) => !m.present && m.answers.length === 60));
  s.members[0].answers[0] = true;
  assert.equal(s.members[1].answers[0], null);
  assert.ok(apelSessionSchema.safeParse(s).success);
});

test("mapping covers every question once and preserves existing categories", () => {
  const questions = Object.values(QUESTION_MAPPING)
    .flat()
    .sort((a, b) => a - b);
  assert.deepEqual(
    questions,
    Array.from({ length: 60 }, (_, i) => i + 1),
  );
  assert.deepEqual(apelScores(Array(60).fill(true)), {
    PNr: 10,
    PNf: 10,
    A: 10,
    EL: 10,
    EAS: 10,
    EAR: 10,
  });
  assert.deepEqual(apelScores(Array(60).fill(false)), {
    PNr: 0,
    PNf: 0,
    A: 0,
    EL: 0,
    EAS: 0,
    EAR: 0,
  });
  const answers = Array(60).fill(false);
  answers[3] = true;
  assert.equal(apelScores(answers).PNr, 1);
});

test("cannot advance while a selected member has not answered", () => {
  const s = started();
  s.members[0].answers[0] = true;
  assert.throws(() => nextApelQuestion(s), /Chaque participant/);
});

test("60 questions produce six pauses including the final block, ignoring absentees", () => {
  let s = started();
  let pauses = 0;
  for (let i = 0; i < 60; i++) {
    assert.equal(s.cur, i);
    s.members[0].answers[i] = true;
    s.members[1].answers[i] = false;
    s = nextApelQuestion(s);
    assert.ok(apelSessionSchema.safeParse(s).success);
    if ((i + 1) % 10 === 0) {
      assert.equal(s.step, "pause");
      pauses++;
      s = continueApelPause(s);
    } else assert.equal(s.step, "test");
  }
  assert.equal(pauses, 6);
  assert.equal(s.step, "reports");
  assert.ok(s.completedAt);
  assert.ok(apelSessionSchema.safeParse(s).success);
  assert.ok(s.members[2].answers.every((v) => v === null));
});

test("collective average keeps fractional scores without rounding", () => {
  const s = started();
  s.members[0].answers = Array(60).fill(false);
  s.members[1].answers = Array(60).fill(false);
  s.members[0].answers[3] = true;
  assert.equal(apelAverage(s.members.slice(0, 2)).PNr, 0.5);
  assert.throws(() => apelAverage([]), /Aucun participant/);
});

test("saved state rejects gaps, duplicate ids, missing consent and invalid pauses", () => {
  const s = started();
  s.cur = 1;
  assert.equal(apelSessionSchema.safeParse(s).success, false);
  s.cur = 0;
  s.consent = false;
  assert.equal(apelSessionSchema.safeParse(s).success, false);
  s.consent = true;
  s.members[1].id = s.members[0].id;
  assert.equal(apelSessionSchema.safeParse(s).success, false);
  const invalid = started();
  invalid.step = "pause";
  invalid.members[0].answers[0] = invalid.members[1].answers[0] = false;
  assert.equal(apelSessionSchema.safeParse(invalid).success, false);
});

test("API requires complete real answers, consent, and appropriate group size", () => {
  const member = { name: "Sophie", role: "Président", answers: Array(60).fill(true) };
  assert.ok(
    apelAnalysisSchema.safeParse({ mode: "individual", consent: true, members: [member] }).success,
  );
  assert.ok(
    apelAnalysisSchema.safeParse({
      mode: "collective",
      consent: true,
      members: [member, { ...member, name: "Marc" }],
    }).success,
  );
  for (const body of [
    { mode: "collective", consent: true, members: [member] },
    { mode: "individual", consent: false, members: [member] },
    { mode: "individual", consent: true, members: [{ ...member, answers: Array(59).fill(true) }] },
    { mode: "individual", consent: true, members: [{ ...member, answers: Array(60).fill(null) }] },
    { mode: "individual", consent: true, members: [{ ...member, name: " " }] },
    { mode: "individual", consent: true, members: [{ ...member, role: "" }] },
  ])
    assert.equal(apelAnalysisSchema.safeParse(body).success, false);
});

test("interrupted reports and agreements survive JSON serialization", () => {
  let s = started();
  s.members.slice(0, 2).forEach((m) => {
    m.answers = Array(60).fill(false);
  });
  s.cur = 59;
  s.step = "pause";
  s = continueApelPause(s);
  s.members[0].report = "Rapport déjà terminé";
  s.agreements[0].accepted = true;
  const recovered = apelSessionSchema.parse(JSON.parse(JSON.stringify(s)));
  assert.equal(recovered.members[0].report, "Rapport déjà terminé");
  assert.equal(recovered.members[1].report, undefined);
  assert.equal(recovered.agreements[0].accepted, true);
});

test("older groups remain recoverable and can generate reports without losing members", () => {
  const s = started();
  s.members = Array.from({ length: 20 }, (_, i) => ({
    ...newApelMember("Membre", `legacy-${i}`),
    name: `Participant ${i + 1}`,
    present: true,
    answers: Array(60).fill(i % 2 === 0),
  }));
  s.cur = 59;
  s.step = "reports";
  s.completedAt = "2026-11-01T12:00:00.000Z";
  s.members[0].report = "Rapport conservé";

  const recovered = apelSessionSchema.parse(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(recovered, s);
  const analysis = { mode: "collective", consent: true, members: recovered.members };
  assert.ok(apelAnalysisSchema.safeParse(analysis).success);

  const extra = { ...s.members[0], id: "legacy-extra" };
  assert.equal(
    apelSessionSchema.safeParse({ ...s, members: [...s.members, extra] }).success,
    false,
  );
  assert.equal(
    apelAnalysisSchema.safeParse({ ...analysis, members: [...analysis.members, extra] }).success,
    false,
  );
});
