(() => {
  "use strict";

  const PASS_THRESHOLD = 60; // >= 60% clears a tier and unlocks the next tier
  const PROGRESS_STORAGE_KEY = "pdsa_public_progress_v1";
  const STRICT_MODE_KEY = "pdsa_public_strict_mode";

  const LAB_TEMPLATES = {
    "Euclid GCD": `def gcd(m, n):\n    while n != 0:\n        (m, n) = (n, m % n)\n    return m\n\nprint("gcd(48, 18) =", gcd(48, 18))\nprint("gcd(89, 55) =", gcd(89, 55))`,
    "Binary Search [l, r)": `def bsearch(seq, v, l, r):\n    if r - l == 0:\n        return False\n    mid = (l + r) // 2\n    print(f"Checking mid={mid}, val={seq[mid]}")\n    if v == seq[mid]:\n        return True\n    if v < seq[mid]:\n        return bsearch(seq, v, l, mid)\n    return bsearch(seq, v, mid + 1, r)\n\nseq = [2, 5, 8, 12, 16]\nprint("Found 10?", bsearch(seq, 10, 0, len(seq)))`,
    "Quicksort Partition": `def partition(L, l, r):\n    yellow = l + 1\n    for green in range(l + 1, r):\n        if L[green] <= L[l]:\n            L[yellow], L[green] = L[green], L[yellow]\n            yellow += 1\n    L[l], L[yellow - 1] = L[yellow - 1], L[l]\n    return yellow - 1\n\narr = [30, 10, 50, 20, 40]\npivot_idx = partition(arr, 0, len(arr))\nprint("After partition:", arr, "pivot at index", pivot_idx)`,
    "BST Inorder & Delete": `class Tree:\n    def __init__(self, val=None):\n        self.value = val\n        if val is not None:\n            self.left = Tree()\n            self.right = Tree()\n        else:\n            self.left = None\n            self.right = None\n    def isempty(self):\n        return self.value is None\n    def insert(self, v):\n        if self.isempty():\n            self.value = v\n            self.left = Tree()\n            self.right = Tree()\n        elif v < self.value:\n            self.left.insert(v)\n        elif v > self.value:\n            self.right.insert(v)\n    def inorder(self):\n        if self.isempty():\n            return []\n        return self.left.inorder() + [self.value] + self.right.inorder()\n\nt = Tree()\nfor x in [50, 30, 70, 20, 40, 60, 80]:\n    t.insert(x)\nprint("Inorder:", t.inorder())`,
    "DP Grid Paths": `def grid_paths(m, n, holes=set()):\n    dp = [[0] * (n + 1) for _ in range(m + 1)]\n    for i in range(m + 1):\n        for j in range(n + 1):\n            if (i, j) in holes:\n                dp[i][j] = 0\n            elif i == 0 and j == 0:\n                dp[i][j] = 1\n            else:\n                up = dp[i][j - 1] if j > 0 else 0\n                left = dp[i - 1][j] if i > 0 else 0\n                dp[i][j] = up + left\n    return dp[m][n]\n\nprint("Paths (0,0)->(3,3) avoiding (1,2):", grid_paths(3, 3, {(1, 2)}))`
  };

  function emptyProgressStore() {
    return {
      mastery: {},
      attempts: [],
      mistakesMap: {},
      mocks: []
    };
  }

  function loadProgressStore() {
    try {
      const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (!raw) return emptyProgressStore();
      const parsed = JSON.parse(raw);
      return {
        mastery: parsed.mastery && typeof parsed.mastery === "object" ? parsed.mastery : {},
        attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
        mistakesMap: parsed.mistakesMap && typeof parsed.mistakesMap === "object" ? parsed.mistakesMap : {},
        mocks: Array.isArray(parsed.mocks) ? parsed.mocks : []
      };
    } catch {
      return emptyProgressStore();
    }
  }

  function buildProgressSnapshot(store) {
    const mistakes = Object.values(store.mistakesMap)
      .filter((m) => !m.resolved)
      .sort((a, b) => b.last_seen - a.last_seen);
    return {
      mastery: store.mastery,
      attempts: store.attempts.slice(0, 100),
      mistakes,
      mocks: store.mocks.slice(0, 20)
    };
  }

  function persistProgressStore(store) {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(store));
    state.progress = buildProgressSnapshot(store);
  }

  const initialStore = loadProgressStore();

  const state = {
    weeks: [],
    store: initialStore,
    progress: buildProgressSnapshot(initialStore),
    view: "dashboard",
    selectedWeek: 1,
    strictMode: localStorage.getItem(STRICT_MODE_KEY) !== "false",
    showCheatSheet: false,
    activeQuiz: null,
    labCode: LAB_TEMPLATES["Euclid GCD"],
    copyNotice: ""
  };

  let quizTimerHandle = null;

  // ---------- Utilities ----------
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function prepareQuestion(rawQ, meta = {}) {
    const indexed = rawQ.options.map((text, idx) => ({
      text,
      isCorrect: idx === rawQ.answer
    }));
    const shuffled = shuffleArray(indexed);
    return {
      ...rawQ,
      ...meta,
      shuffledOptions: shuffled.map((o) => o.text),
      correctShuffledIndex: shuffled.findIndex((o) => o.isCorrect)
    };
  }

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function getMastery(quizId) {
    return (
      state.progress.mastery[quizId] || {
        quiz_id: quizId,
        easy_passed: 0,
        medium_passed: 0,
        hard_passed: 0,
        best_easy: 0,
        best_medium: 0,
        best_hard: 0
      }
    );
  }

  function isTierUnlocked(quizId, tier) {
    if (!state.strictMode) return true;
    if (tier === "easy") return true;
    const m = getMastery(quizId);
    if (tier === "medium") return Boolean(m.easy_passed);
    if (tier === "hard") return Boolean(m.medium_passed);
    return true;
  }

  function computeXP() {
    let xp = 0;
    for (const m of Object.values(state.progress.mastery)) {
      if (m.easy_passed) xp += 25;
      if (m.medium_passed) xp += 50;
      if (m.hard_passed) xp += 100;
    }
    xp += state.progress.mocks.length * 150;
    return xp;
  }

  function computeCertificationMetrics() {
    const weekendScores = state.weeks.map((w) => {
      const m = getMastery(w.weekendQuiz.id);
      return Math.round((m.best_easy + m.best_medium + m.best_hard) / 3);
    });
    const sortedBest6 = weekendScores.slice().sort((a, b) => b - a).slice(0, 6);
    const assignmentAvg =
      sortedBest6.length > 0
        ? sortedBest6.reduce((s, v) => s + v, 0) / sortedBest6.length
        : 0;

    const bestExam =
      state.progress.mocks.length > 0
        ? Math.max(...state.progress.mocks.map((m) => Number(m.percentage)))
        : 0;

    const finalScore = 0.25 * assignmentAvg + 0.75 * bestExam;
    const passedAssign = assignmentAvg >= 40;
    const passedExam = bestExam >= 40;
    const passedTotal = finalScore >= 40;
    const eligible = passedAssign && passedExam && passedTotal;

    let tier = "Not Yet Eligible";
    let tierClass = "badge-locked";
    if (eligible) {
      if (finalScore >= 90) {
        tier = "Elite + Gold";
        tierClass = "badge-gold";
      } else if (finalScore >= 75) {
        tier = "Elite + Silver";
        tierClass = "badge-easy";
      } else if (finalScore >= 60) {
        tier = "Elite";
        tierClass = "badge-medium";
      } else {
        tier = "Successfully Completed";
        tierClass = "badge-easy";
      }
    }

    return {
      weekendScores,
      assignmentAvg: Number(assignmentAvg.toFixed(1)),
      bestExam: Number(bestExam.toFixed(1)),
      finalScore: Number(finalScore.toFixed(1)),
      passedAssign,
      passedExam,
      passedTotal,
      eligible,
      tier,
      tierClass
    };
  }

  function findQuestionById(qid) {
    for (const w of state.weeks) {
      for (const cls of w.classes) {
        for (const diff of ["easy", "medium", "hard"]) {
          const found = cls.levels[diff].find((q) => q.id === qid);
          if (found) {
            return {
              question: found,
              week: w.week,
              difficulty: diff,
              sourceTitle: `Week ${w.week} Class ${cls.classNumber}: ${cls.title}`,
              quizId: cls.id
            };
          }
        }
      }
      for (const diff of ["easy", "medium", "hard"]) {
        const found = w.weekendQuiz.levels[diff].find((q) => q.id === qid);
        if (found) {
          return {
            question: found,
            week: w.week,
            difficulty: diff,
            sourceTitle: w.weekendQuiz.title,
            quizId: w.weekendQuiz.id
          };
        }
      }
    }
    return null;
  }

  function getNextRecommendedClass() {
    for (const w of state.weeks) {
      for (const cls of w.classes) {
        const m = getMastery(cls.id);
        if (!m.easy_passed) return { week: w.week, cls, tier: "easy" };
        if (!m.medium_passed) return { week: w.week, cls, tier: "medium" };
        if (!m.hard_passed) return { week: w.week, cls, tier: "hard" };
      }
    }
    return null;
  }

  // ---------- Static Data & Browser Storage ----------
  async function fetchInitialData() {
    const weekPromises = [];
    for (let i = 1; i <= 8; i++) {
      weekPromises.push(
        fetch(`./data/week${i}.json`).then((res) => {
          if (!res.ok) throw new Error(`Failed to load week${i}.json`);
          return res.json();
        })
      );
    }
    state.weeks = await Promise.all(weekPromises);
    state.store = loadProgressStore();
    state.progress = buildProgressSnapshot(state.store);
  }

  function saveAttempt(payload) {
    const quizId = String(payload.quiz_id || "");
    const quizType = String(payload.quiz_type || "class");
    const week = Number(payload.week || 1);
    const difficulty = String(payload.difficulty || "easy");
    const score = Number(payload.score || 0);
    const total = Math.max(1, Number(payload.total || 1));
    const passed = payload.passed ? 1 : 0;
    const timeSpent = Number(payload.time_spent_sec || 0);
    const wrongQids = Array.isArray(payload.wrong_question_ids) ? payload.wrong_question_ids : [];
    const correctQids = Array.isArray(payload.correct_question_ids) ? payload.correct_question_ids : [];
    const now = Math.floor(Date.now() / 1000);
    const pct = Math.round((score / total) * 100);

    const store = state.store;
    store.attempts.unshift({
      quiz_id: quizId,
      quiz_type: quizType,
      week,
      difficulty,
      score,
      total,
      passed,
      time_spent_sec: timeSpent,
      created_at: now
    });
    if (store.attempts.length > 100) {
      store.attempts = store.attempts.slice(0, 100);
    }

    if (!store.mastery[quizId]) {
      store.mastery[quizId] = {
        quiz_id: quizId,
        easy_passed: 0,
        medium_passed: 0,
        hard_passed: 0,
        best_easy: 0,
        best_medium: 0,
        best_hard: 0,
        updated_at: now
      };
    }

    const m = store.mastery[quizId];
    if (difficulty === "easy") {
      m.easy_passed = Math.max(m.easy_passed, passed);
      m.best_easy = Math.max(m.best_easy, pct);
    } else if (difficulty === "medium") {
      m.medium_passed = Math.max(m.medium_passed, passed);
      m.best_medium = Math.max(m.best_medium, pct);
    } else if (difficulty === "hard") {
      m.hard_passed = Math.max(m.hard_passed, passed);
      m.best_hard = Math.max(m.best_hard, pct);
    }
    m.updated_at = now;

    for (const qid of wrongQids) {
      if (store.mistakesMap[qid]) {
        store.mistakesMap[qid].wrong_count += 1;
        store.mistakesMap[qid].resolved = 0;
        store.mistakesMap[qid].last_seen = now;
      } else {
        store.mistakesMap[qid] = {
          question_id: qid,
          quiz_id: quizId,
          week,
          difficulty,
          wrong_count: 1,
          resolved: 0,
          last_seen: now
        };
      }
    }

    for (const qid of correctQids) {
      if (store.mistakesMap[qid]) {
        store.mistakesMap[qid].resolved = 1;
      }
    }

    persistProgressStore(store);
  }

  function saveMockExam(payload) {
    const score = Number(payload.score || 0);
    const total = Math.max(1, Number(payload.total || 1));
    const pct = Number(payload.percentage ?? ((score / total) * 100).toFixed(1));
    const timeSpent = Number(payload.time_spent_sec || 0);
    const breakdown = payload.breakdown || {};
    const now = Math.floor(Date.now() / 1000);

    const store = state.store;
    store.mocks.unshift({
      score,
      total,
      percentage: pct,
      time_spent_sec: timeSpent,
      breakdown_json: JSON.stringify(breakdown),
      created_at: now
    });
    if (store.mocks.length > 20) {
      store.mocks = store.mocks.slice(0, 20);
    }

    persistProgressStore(store);
  }

  function resolveMistake(qid) {
    if (state.store.mistakesMap[qid]) {
      state.store.mistakesMap[qid].resolved = 1;
      persistProgressStore(state.store);
    }
  }

  function resetProgress() {
    state.store = emptyProgressStore();
    persistProgressStore(state.store);
  }

  // ---------- Quiz Launchers ----------
  function stopQuizTimer() {
    if (quizTimerHandle) {
      clearInterval(quizTimerHandle);
      quizTimerHandle = null;
    }
  }

  function startClassTierQuiz(weekNum, classId, difficulty) {
    const week = state.weeks.find((w) => w.week === weekNum);
    const cls = week?.classes.find((c) => c.id === classId);
    if (!cls) return;
    if (!isTierUnlocked(classId, difficulty)) return;

    const questions = cls.levels[difficulty].map((q) =>
      prepareQuestion(q, { difficulty, week: weekNum, quizId: classId })
    );

    stopQuizTimer();
    state.activeQuiz = {
      mode: "single_tier",
      quizId: classId,
      quizType: "class",
      week: weekNum,
      difficulty,
      title: `Week ${weekNum} • Class ${cls.classNumber}: ${cls.title}`,
      subtitle: `${difficulty.toUpperCase()} Level`,
      questions,
      index: 0,
      selectedIndex: null,
      submittedCurrent: false,
      answers: [],
      startedAt: Date.now(),
      elapsedSec: 0,
      timeLimitSec: null,
      finished: false
    };
    quizTimerHandle = setInterval(() => {
      if (state.activeQuiz && !state.activeQuiz.finished) {
        state.activeQuiz.elapsedSec += 1;
        const el = document.getElementById("quiz-timer-display");
        if (el) el.textContent = formatTime(state.activeQuiz.elapsedSec);
      }
    }, 1000);
    render();
  }

  function startWeekendTierQuiz(weekNum, difficulty) {
    const week = state.weeks.find((w) => w.week === weekNum);
    if (!week) return;
    const wq = week.weekendQuiz;
    if (!isTierUnlocked(wq.id, difficulty)) return;

    const questions = wq.levels[difficulty].map((q) =>
      prepareQuestion(q, { difficulty, week: weekNum, quizId: wq.id })
    );

    stopQuizTimer();
    state.activeQuiz = {
      mode: "single_tier",
      quizId: wq.id,
      quizType: "weekend",
      week: weekNum,
      difficulty,
      title: wq.title,
      subtitle: `Stage: ${difficulty.toUpperCase()}`,
      questions,
      index: 0,
      selectedIndex: null,
      submittedCurrent: false,
      answers: [],
      startedAt: Date.now(),
      elapsedSec: 0,
      timeLimitSec: Math.round((wq.timeLimitMinutes || 30) / 3) * 60,
      finished: false
    };
    startCountdownOrElapsed();
    render();
  }

  function startFullAscendingWeekendQuiz(weekNum) {
    const week = state.weeks.find((w) => w.week === weekNum);
    if (!week) return;
    const wq = week.weekendQuiz;

    const questions = [
      ...wq.levels.easy.map((q) =>
        prepareQuestion(q, { difficulty: "easy", week: weekNum, quizId: wq.id })
      ),
      ...wq.levels.medium.map((q) =>
        prepareQuestion(q, { difficulty: "medium", week: weekNum, quizId: wq.id })
      ),
      ...wq.levels.hard.map((q) =>
        prepareQuestion(q, { difficulty: "hard", week: weekNum, quizId: wq.id })
      )
    ];

    stopQuizTimer();
    state.activeQuiz = {
      mode: "ascending_ladder",
      quizId: wq.id,
      quizType: "weekend",
      week: weekNum,
      difficulty: "ascending",
      title: wq.title,
      subtitle: "Full Successive Ladder (Easy → Medium → Hard)",
      questions,
      index: 0,
      selectedIndex: null,
      submittedCurrent: false,
      answers: [],
      startedAt: Date.now(),
      elapsedSec: 0,
      timeLimitSec: (wq.timeLimitMinutes || 30) * 60,
      finished: false
    };
    startCountdownOrElapsed();
    render();
  }

  function startCertificationMock(totalQuestions = 24) {
    const perWeek = Math.max(2, Math.floor(totalQuestions / 8));
    const easyPool = [];
    const medPool = [];
    const hardPool = [];

    for (const w of state.weeks) {
      const wEasy = [];
      const wMed = [];
      const wHard = [];
      for (const cls of w.classes) {
        wEasy.push(...cls.levels.easy.map((q) => ({ q, week: w.week, quizId: cls.id })));
        wMed.push(...cls.levels.medium.map((q) => ({ q, week: w.week, quizId: cls.id })));
        wHard.push(...cls.levels.hard.map((q) => ({ q, week: w.week, quizId: cls.id })));
      }
      wEasy.push(...w.weekendQuiz.levels.easy.map((q) => ({ q, week: w.week, quizId: w.weekendQuiz.id })));
      wMed.push(...w.weekendQuiz.levels.medium.map((q) => ({ q, week: w.week, quizId: w.weekendQuiz.id })));
      wHard.push(...w.weekendQuiz.levels.hard.map((q) => ({ q, week: w.week, quizId: w.weekendQuiz.id })));

      const ePick = shuffleArray(wEasy).slice(0, Math.max(1, Math.round(perWeek * 0.25)));
      const mPick = shuffleArray(wMed).slice(0, Math.max(1, Math.round(perWeek * 0.4)));
      const hPick = shuffleArray(wHard).slice(
        0,
        Math.max(1, perWeek - ePick.length - mPick.length)
      );

      easyPool.push(...ePick.map((x) => prepareQuestion(x.q, { difficulty: "easy", week: x.week, quizId: x.quizId })));
      medPool.push(...mPick.map((x) => prepareQuestion(x.q, { difficulty: "medium", week: x.week, quizId: x.quizId })));
      hardPool.push(...hPick.map((x) => prepareQuestion(x.q, { difficulty: "hard", week: x.week, quizId: x.quizId })));
    }

    const questions = [
      ...shuffleArray(easyPool),
      ...shuffleArray(medPool),
      ...shuffleArray(hardPool)
    ];

    stopQuizTimer();
    state.activeQuiz = {
      mode: "mock_exam",
      quizId: "mock-exam",
      quizType: "mock",
      week: 0,
      difficulty: "mixed",
      title: `NPTEL Certification Mock Exam (${questions.length} Qs)`,
      subtitle: "Proctored Simulation • Difficulty ramps Easy → Medium → Hard",
      questions,
      index: 0,
      userSelections: new Array(questions.length).fill(null),
      startedAt: Date.now(),
      elapsedSec: 0,
      timeLimitSec: questions.length * 120,
      finished: false
    };
    startCountdownOrElapsed();
    render();
  }

  function startMistakeDrill() {
    const resolvedItems = [];
    for (const m of state.progress.mistakes) {
      const info = findQuestionById(m.question_id);
      if (info) {
        resolvedItems.push(
          prepareQuestion(info.question, {
            difficulty: info.difficulty,
            week: info.week,
            quizId: info.quizId,
            sourceTitle: info.sourceTitle
          })
        );
      }
    }
    if (resolvedItems.length === 0) return;

    const order = { easy: 0, medium: 1, hard: 2 };
    resolvedItems.sort((a, b) => order[a.difficulty] - order[b.difficulty]);

    stopQuizTimer();
    state.activeQuiz = {
      mode: "mistake_drill",
      quizId: "mistake-drill",
      quizType: "review",
      week: 0,
      difficulty: "mixed",
      title: "Mistake Review Drill",
      subtitle: `${resolvedItems.length} weak question(s) ordered Easy → Hard`,
      questions: resolvedItems,
      index: 0,
      selectedIndex: null,
      submittedCurrent: false,
      answers: [],
      startedAt: Date.now(),
      elapsedSec: 0,
      timeLimitSec: null,
      finished: false
    };
    render();
  }

  function startCountdownOrElapsed() {
    quizTimerHandle = setInterval(() => {
      const aq = state.activeQuiz;
      if (!aq || aq.finished) return;
      aq.elapsedSec += 1;
      const el = document.getElementById("quiz-timer-display");
      if (aq.timeLimitSec != null) {
        const remaining = Math.max(0, aq.timeLimitSec - aq.elapsedSec);
        if (el) el.textContent = `⏱ ${formatTime(remaining)}`;
        if (remaining === 0) {
          if (aq.mode === "mock_exam") finishMockExam();
          else finishStandardQuiz();
        }
      } else if (el) {
        el.textContent = formatTime(aq.elapsedSec);
      }
    }, 1000);
  }

  function submitCurrentQuizAnswer() {
    const aq = state.activeQuiz;
    if (!aq || aq.selectedIndex === null || aq.submittedCurrent) return;
    const q = aq.questions[aq.index];
    const isCorrect = aq.selectedIndex === q.correctShuffledIndex;
    aq.submittedCurrent = true;
    aq.answers.push({
      questionId: q.id,
      quizId: q.quizId,
      week: q.week,
      difficulty: q.difficulty,
      selected: aq.selectedIndex,
      correct: q.correctShuffledIndex,
      isCorrect
    });

    if (aq.mode === "mistake_drill" && isCorrect) {
      resolveMistake(q.id);
    }
    render();
  }

  function nextQuizQuestion() {
    const aq = state.activeQuiz;
    if (!aq) return;
    if (aq.index + 1 < aq.questions.length) {
      aq.index += 1;
      aq.selectedIndex = null;
      aq.submittedCurrent = false;
      render();
    } else {
      finishStandardQuiz();
    }
  }

  function finishStandardQuiz() {
    const aq = state.activeQuiz;
    if (!aq || aq.finished) return;
    aq.finished = true;
    stopQuizTimer();

    if (aq.mode === "single_tier") {
      const score = aq.answers.filter((a) => a.isCorrect).length;
      const total = aq.questions.length;
      const pct = Math.round((score / total) * 100);
      const passed = pct >= PASS_THRESHOLD;
      const wrongIds = aq.answers.filter((a) => !a.isCorrect).map((a) => a.questionId);
      const correctIds = aq.answers.filter((a) => a.isCorrect).map((a) => a.questionId);

      saveAttempt({
        quiz_id: aq.quizId,
        quiz_type: aq.quizType,
        week: aq.week,
        difficulty: aq.difficulty,
        score,
        total,
        passed,
        time_spent_sec: aq.elapsedSec,
        answers: aq.answers,
        wrong_question_ids: wrongIds,
        correct_question_ids: correctIds
      });
    } else if (aq.mode === "ascending_ladder") {
      for (const tier of ["easy", "medium", "hard"]) {
        const tierQs = aq.questions.filter((q) => q.difficulty === tier);
        const tierAns = aq.answers.filter((a) => a.difficulty === tier);
        const score = tierAns.filter((a) => a.isCorrect).length;
        const total = tierQs.length || 1;
        const pct = Math.round((score / total) * 100);
        saveAttempt({
          quiz_id: aq.quizId,
          quiz_type: "weekend",
          week: aq.week,
          difficulty: tier,
          score,
          total,
          passed: pct >= PASS_THRESHOLD,
          time_spent_sec: Math.round(aq.elapsedSec / 3),
          answers: tierAns,
          wrong_question_ids: tierAns.filter((a) => !a.isCorrect).map((a) => a.questionId),
          correct_question_ids: tierAns.filter((a) => a.isCorrect).map((a) => a.questionId)
        });
      }
    }
    render();
  }

  function finishMockExam() {
    const aq = state.activeQuiz;
    if (!aq || aq.finished) return;
    aq.finished = true;
    stopQuizTimer();

    let score = 0;
    const byWeek = {};
    const byDiff = { easy: [0, 0], medium: [0, 0], hard: [0, 0] };
    const wrongIds = [];
    const correctIds = [];

    aq.questions.forEach((q, idx) => {
      const sel = aq.userSelections[idx];
      const ok = sel === q.correctShuffledIndex;
      if (ok) {
        score += 1;
        correctIds.push(q.id);
      } else {
        wrongIds.push(q.id);
      }
      if (!byWeek[q.week]) byWeek[q.week] = [0, 0];
      byWeek[q.week][1] += 1;
      if (ok) byWeek[q.week][0] += 1;

      byDiff[q.difficulty][1] += 1;
      if (ok) byDiff[q.difficulty][0] += 1;
    });

    const total = aq.questions.length;
    const pct = Number(((score / total) * 100).toFixed(1));
    aq.mockSummary = { score, total, pct, byWeek, byDiff };

    saveMockExam({
      score,
      total,
      percentage: pct,
      time_spent_sec: aq.elapsedSec,
      breakdown: { byWeek, byDiff }
    });

    if (wrongIds.length > 0 || correctIds.length > 0) {
      saveAttempt({
        quiz_id: "mock-exam",
        quiz_type: "mock",
        week: 0,
        difficulty: "mixed",
        score,
        total,
        passed: pct >= 40,
        time_spent_sec: aq.elapsedSec,
        answers: [],
        wrong_question_ids: wrongIds,
        correct_question_ids: correctIds
      });
    }

    render();
  }

  // ---------- Views ----------
  function renderDashboard() {
    const totalClasses = state.weeks.reduce((s, w) => s + w.classes.length, 0);
    let easyCleared = 0;
    let hardMastered = 0;
    for (const w of state.weeks) {
      for (const cls of w.classes) {
        const m = getMastery(cls.id);
        if (m.easy_passed) easyCleared += 1;
        if (m.hard_passed) hardMastered += 1;
      }
    }
    const weekendCleared = state.weeks.filter((w) => getMastery(w.weekendQuiz.id).hard_passed).length;
    const cert = computeCertificationMetrics();
    const nextRec = getNextRecommendedClass();
    const classPct = totalClasses ? Math.round((hardMastered / totalClasses) * 100) : 0;
    const mistakeCount = state.progress.mistakes.length;

    return `
      <div class="grid-4" style="margin-bottom: 18px;">
        <div class="card stat-card">
          <span class="stat-label">Classes Mastered (All 3 Levels)</span>
          <span class="stat-value">${hardMastered} / ${totalClasses}</span>
          <div class="progress-track"><div class="progress-fill" style="width:${classPct}%"></div></div>
          <span class="stat-sub">${easyCleared} classes started</span>
        </div>
        <div class="card stat-card">
          <span class="stat-label">Weekend Quizzes Mastered</span>
          <span class="stat-value">${weekendCleared} / 8</span>
          <span class="stat-sub">Best 6 of 8 avg: ${cert.assignmentAvg}%</span>
        </div>
        <div class="card stat-card">
          <span class="stat-label">Best Certification Mock</span>
          <span class="stat-value">${cert.bestExam}%</span>
          <span class="stat-sub">Needs ≥ 40% to pass exam</span>
        </div>
        <div class="card stat-card">
          <span class="stat-label">Projected Final NPTEL Score</span>
          <span class="stat-value">${cert.finalScore}%</span>
          <div><span class="badge ${cert.tierClass}">${cert.tier}</span></div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom: 18px;">
        <div class="card">
          <h2 style="font-size:1.08rem; margin-bottom:10px;">🎯 Next Recommended Step</h2>
          ${
            nextRec
              ? `
            <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:12px;">
              Continue your progressive training in <strong>Week ${nextRec.week} • Class ${nextRec.cls.classNumber}</strong>:
              <br/><span style="color:#fff; font-weight:600;">${escapeHtml(nextRec.cls.title)}</span>
            </p>
            <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
              <span class="badge badge-${nextRec.tier}">Next Tier: ${nextRec.tier.toUpperCase()}</span>
              <button class="btn-primary btn-sm" id="btn-start-next-rec">Start ${nextRec.tier.toUpperCase()} Quiz →</button>
              <button class="btn-secondary btn-sm" data-goto="classes">Browse All 45 Classes</button>
              ${
                mistakeCount > 0
                  ? `<button class="btn-ghost btn-sm" data-goto="mistakes">🎯 ${mistakeCount} Mistake(s)</button>`
                  : ""
              }
            </div>`
              : `
            <p style="color:#6ee7b7; font-weight:600; margin-bottom:12px;">
              All 45 classes mastered through Hard level! Focus on Weekend Quizzes & Certification Mock Exams.
            </p>
            <button class="btn-primary" data-goto="certification">Take Certification Mock Exam →</button>`
          }
          <p style="font-size:0.76rem; color:var(--text-muted); margin-top:12px;">
            Progress is saved privately in this browser's local storage.
          </p>
        </div>

        <div class="card">
          <h2 style="font-size:1.08rem; margin-bottom:10px;">🎓 NPTEL Certification Eligibility</h2>
          <p style="font-size:0.84rem; color:var(--text-muted); margin-bottom:12px;">
            Formula: <strong>25% × Best 6/8 Weekend Quizzes + 75% × Proctored Exam</strong>
          </p>
          <div style="display:flex; flex-direction:column; gap:8px; font-size:0.88rem;">
            <div style="display:flex; justify-content:space-between;">
              <span>1. Assignment Score ≥ 40%</span>
              <strong style="color:${cert.passedAssign ? "var(--easy)" : "var(--medium)"}">${cert.assignmentAvg}% ${cert.passedAssign ? "✓" : "•"}</strong>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span>2. Proctored Exam Score ≥ 40%</span>
              <strong style="color:${cert.passedExam ? "var(--easy)" : "var(--medium)"}">${cert.bestExam}% ${cert.passedExam ? "✓" : "•"}</strong>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span>3. Combined Final Score ≥ 40%</span>
              <strong style="color:${cert.passedTotal ? "var(--easy)" : "var(--medium)"}">${cert.finalScore}% ${cert.passedTotal ? "✓" : "•"}</strong>
            </div>
          </div>
          <p style="font-size:0.78rem; color:var(--text-muted); margin-top:10px;">
            Tiers: 40–59% Pass • 60–74% Elite • 75–89% Elite+Silver • 90%+ Elite+Gold
          </p>
        </div>
      </div>

      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <h2 style="font-size:1.08rem;">📅 8-Week Course Roadmap</h2>
          <div style="display:flex; gap:8px; align-items:center;">
            <label style="font-size:0.82rem; color:var(--text-muted); display:flex; align-items:center; gap:6px; cursor:pointer;">
              <input type="checkbox" id="dash-strict-toggle" ${state.strictMode ? "checked" : ""} />
              Strict Easy → Medium → Hard
            </label>
            <button class="btn-danger btn-sm" id="btn-reset-progress">Reset Progress</button>
          </div>
        </div>
        <div class="grid-4">
          ${state.weeks
            .map((w) => {
              const cleared = w.classes.filter((c) => getMastery(c.id).hard_passed).length;
              const wqM = getMastery(w.weekendQuiz.id);
              const wqDone = wqM.hard_passed ? "✓ Mastered" : wqM.easy_passed ? "In Progress" : "Not Started";
              return `
                <div class="card" style="padding:14px; background:var(--bg-elevated); cursor:pointer;" data-open-week="${w.week}">
                  <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
                    <span class="class-num">Week ${w.week}</span>
                    <span style="font-size:0.76rem; color:var(--text-muted);">${cleared}/${w.classes.length} classes</span>
                  </div>
                  <div style="font-weight:700; font-size:0.9rem; margin-bottom:6px;">${escapeHtml(w.title)}</div>
                  <div style="font-size:0.76rem; color:${wqM.hard_passed ? "var(--easy)" : "var(--text-muted)"};">Weekend: ${wqDone}</div>
                </div>`;
            })
            .join("")}
        </div>
      </div>
    `;
  }

  function renderClassesView() {
    const week = state.weeks.find((w) => w.week === state.selectedWeek) || state.weeks[0];
    if (!week) return "<p>Loading weeks...</p>";

    const wq = week.weekendQuiz;
    const wqM = getMastery(wq.id);

    return `
      <div class="week-tabs">
        ${state.weeks
          .map(
            (w) => `
          <button class="week-tab ${w.week === week.week ? "active" : ""}" data-select-week="${w.week}">
            Week ${w.week} (${w.classes.length})
          </button>`
          )
          .join("")}
      </div>

      <div class="card" style="margin-bottom:18px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
              <span class="class-num">Week ${week.week}</span>
              <span class="badge badge-gold">${escapeHtml(week.examWeight)}</span>
            </div>
            <h2 style="font-size:1.2rem; margin-bottom:4px;">${escapeHtml(week.title)}</h2>
            <p style="color:var(--text-muted); font-size:0.9rem;">${escapeHtml(week.summary)}</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn-secondary btn-sm" id="btn-toggle-cheatsheet">
              ${state.showCheatSheet ? "Hide" : "Show"} Exam Cheat Sheet
            </button>
            <button class="btn-primary btn-sm" data-start-weekend-full="${week.week}">
              🗓️ Week ${week.week} Weekend Quiz
            </button>
          </div>
        </div>

        ${
          state.showCheatSheet
            ? `
          <div style="margin-top:16px; padding-top:16px; border-top:1px solid var(--border); display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:14px;">
            ${week.cheatSheet
              .map(
                (sec) => `
              <div style="background:var(--bg-elevated); border:1px solid var(--border); border-radius:10px; padding:14px;">
                <h4 style="font-size:0.9rem; color:#93c5fd; margin-bottom:8px;">${escapeHtml(sec.heading)}</h4>
                <ul style="padding-left:18px; font-size:0.84rem; color:#cbd5e1; display:flex; flex-direction:column; gap:6px;">
                  ${sec.points.map((pt) => `<li>${escapeHtml(pt)}</li>`).join("")}
                </ul>
              </div>`
              )
              .join("")}
          </div>`
            : ""
        }
      </div>

      <div class="class-list">
        ${week.classes
          .map((cls) => {
            const m = getMastery(cls.id);
            const medOpen = isTierUnlocked(cls.id, "medium");
            const hardOpen = isTierUnlocked(cls.id, "hard");
            return `
              <div class="class-card">
                <div class="class-info">
                  <div class="class-title-row">
                    <span class="class-num">Class ${cls.classNumber}</span>
                    <span class="class-title">${escapeHtml(cls.title)}</span>
                    <span style="font-size:0.76rem; color:var(--text-muted);">• ${cls.duration}</span>
                  </div>
                  <div class="concept-tags">
                    ${cls.keyConcepts.map((k) => `<span class="concept-tag">${escapeHtml(k)}</span>`).join("")}
                  </div>
                </div>
                <div class="tier-actions">
                  <button class="tier-btn ${m.easy_passed ? "passed-easy" : ""}" data-class-quiz="${cls.id}" data-diff="easy">
                    ${m.easy_passed ? "✓" : "▶"} Easy ${m.best_easy ? `(${m.best_easy}%)` : ""}
                  </button>
                  <button class="tier-btn ${m.medium_passed ? "passed-medium" : ""}" ${medOpen ? "" : "disabled"} data-class-quiz="${cls.id}" data-diff="medium" title="${medOpen ? "Start Medium" : "Score ≥60% on Easy to unlock"}">
                    ${medOpen ? (m.medium_passed ? "✓" : "▶") : "🔒"} Medium ${m.best_medium ? `(${m.best_medium}%)` : ""}
                  </button>
                  <button class="tier-btn ${m.hard_passed ? "passed-hard" : ""}" ${hardOpen ? "" : "disabled"} data-class-quiz="${cls.id}" data-diff="hard" title="${hardOpen ? "Start Hard" : "Score ≥60% on Medium to unlock"}">
                    ${hardOpen ? (m.hard_passed ? "✓" : "▶") : "🔒"} Hard ${m.best_hard ? `(${m.best_hard}%)` : ""}
                  </button>
                </div>
              </div>`;
          })
          .join("")}

        <div class="class-card" style="border-color:rgba(139, 92, 246, 0.5); background:linear-gradient(135deg, rgba(37,99,235,0.12), rgba(139,92,246,0.12));">
          <div class="class-info">
            <div class="class-title-row">
              <span class="badge badge-gold">Weekend Quiz</span>
              <span class="class-title">${escapeHtml(wq.title)}</span>
            </div>
            <p style="font-size:0.84rem; color:var(--text-muted);">
              9 certification-style questions (3 Easy → 3 Medium → 3 Hard) • ${wq.timeLimitMinutes} min limit
            </p>
          </div>
          <div class="tier-actions">
            <button class="btn-primary btn-sm" data-start-weekend-full="${week.week}">
              ${wqM.hard_passed ? "↻ Retake" : "▶ Start"} Full Ascending Test
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderWeekendView() {
    return `
      <div class="card" style="margin-bottom:18px;">
        <h2 style="font-size:1.15rem; margin-bottom:6px;">🗓️ Weekly Weekend Assessments (25% NPTEL Weightage)</h2>
        <p style="color:var(--text-muted); font-size:0.9rem;">
          Each Weekend Quiz tests the full week's lectures in 3 successively harder tiers (<strong>Easy → Medium → Hard</strong>).
          Take the <strong>Full Ascending Test</strong> (9 questions ramping up in difficulty) or clear one stage at a time.
        </p>
      </div>

      <div class="class-list">
        ${state.weeks
          .map((w) => {
            const wq = w.weekendQuiz;
            const m = getMastery(wq.id);
            const medOpen = isTierUnlocked(wq.id, "medium");
            const hardOpen = isTierUnlocked(wq.id, "hard");
            const avg = Math.round((m.best_easy + m.best_medium + m.best_hard) / 3);
            return `
              <div class="class-card">
                <div class="class-info">
                  <div class="class-title-row">
                    <span class="class-num">Week ${w.week}</span>
                    <span class="class-title">${escapeHtml(wq.title)}</span>
                    <span class="badge ${avg >= 60 ? "badge-easy" : "badge-locked"}">Best Avg: ${avg}%</span>
                  </div>
                  <p style="font-size:0.84rem; color:var(--text-muted);">
                    3 Easy • 3 Medium • 3 Hard • Time budget: ${wq.timeLimitMinutes} min
                  </p>
                </div>
                <div class="tier-actions">
                  <button class="tier-btn ${m.easy_passed ? "passed-easy" : ""}" data-weekend-tier="${w.week}" data-diff="easy">
                    ${m.easy_passed ? "✓" : "▶"} Easy ${m.best_easy ? `(${m.best_easy}%)` : ""}
                  </button>
                  <button class="tier-btn ${m.medium_passed ? "passed-medium" : ""}" ${medOpen ? "" : "disabled"} data-weekend-tier="${w.week}" data-diff="medium">
                    ${medOpen ? (m.medium_passed ? "✓" : "▶") : "🔒"} Medium ${m.best_medium ? `(${m.best_medium}%)` : ""}
                  </button>
                  <button class="tier-btn ${m.hard_passed ? "passed-hard" : ""}" ${hardOpen ? "" : "disabled"} data-weekend-tier="${w.week}" data-diff="hard">
                    ${hardOpen ? (m.hard_passed ? "✓" : "▶") : "🔒"} Hard ${m.best_hard ? `(${m.best_hard}%)` : ""}
                  </button>
                  <button class="btn-primary btn-sm" data-start-weekend-full="${w.week}">
                    Full Ladder →
                  </button>
                </div>
              </div>`;
          })
          .join("")}
      </div>
    `;
  }

  function renderCertificationView() {
    const cert = computeCertificationMetrics();
    return `
      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <h2 style="font-size:1.15rem; margin-bottom:8px;">🎓 NPTEL Proctored Exam Simulator</h2>
          <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:14px;">
            Simulates the center-proctored NPTEL exam (75% of final certificate score). Questions span all 8 weeks and increase successively from Easy to Hard with no negative marking.
          </p>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button class="btn-primary" data-start-mock="16">Quick Mock (16 Qs • 32m)</button>
            <button class="btn-primary" data-start-mock="24">Standard Mock (24 Qs • 48m)</button>
            <button class="btn-secondary" data-start-mock="40">Full Exam (40 Qs • 80m)</button>
          </div>
        </div>

        <div class="card">
          <h2 style="font-size:1.15rem; margin-bottom:8px;">📊 Certificate Readiness</h2>
          <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
            <span class="stat-value">${cert.finalScore}%</span>
            <span class="badge ${cert.tierClass}">${cert.tier}</span>
          </div>
          <p style="font-size:0.84rem; color:var(--text-muted);">
            Best 6/8 Weekend Avg: <strong>${cert.assignmentAvg}%</strong> (25% weight) •
            Best Mock Exam: <strong>${cert.bestExam}%</strong> (75% weight)
          </p>
        </div>
      </div>

      <div class="card">
        <h3 style="font-size:1.02rem; margin-bottom:12px;">Recent Mock Exam Attempts</h3>
        ${
          state.progress.mocks.length === 0
            ? `<p style="color:var(--text-muted); font-size:0.9rem;">No mock exams completed yet. Launch one above to benchmark your readiness!</p>`
            : `<div class="class-list">
                ${state.progress.mocks
                  .map((m) => {
                    const dt = new Date(m.created_at * 1000).toLocaleString();
                    const passed = m.percentage >= 40;
                    return `
                      <div class="class-card" style="padding:12px 16px;">
                        <div>
                          <strong>${m.score} / ${m.total} (${m.percentage}%)</strong>
                          <div style="font-size:0.8rem; color:var(--text-muted);">${dt} • Time: ${formatTime(m.time_spent_sec)}</div>
                        </div>
                        <span class="badge ${passed ? "badge-easy" : "badge-hard"}">${passed ? "Passed ≥ 40%" : "Below 40%"}</span>
                      </div>`;
                  })
                  .join("")}
              </div>`
        }
      </div>
    `;
  }

  function renderMistakesView() {
    const items = state.progress.mistakes
      .map((m) => ({ meta: m, info: findQuestionById(m.question_id) }))
      .filter((x) => x.info);

    return `
      <div class="card" style="margin-bottom:18px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
        <div>
          <h2 style="font-size:1.15rem; margin-bottom:4px;">🎯 Mistake Review Notebook</h2>
          <p style="color:var(--text-muted); font-size:0.88rem;">
            Any question you miss automatically appears here in your browser. Answer it correctly in a drill to mark it resolved.
          </p>
        </div>
        <button class="btn-primary" id="btn-drill-mistakes" ${items.length === 0 ? "disabled" : ""}>
          ▶ Drill ${items.length} Mistake(s)
        </button>
      </div>

      ${
        items.length === 0
          ? `<div class="card"><p style="color:#6ee7b7; font-weight:600;">Zero unresolved mistakes right now! Keep pushing onto harder levels.</p></div>`
          : `<div class="class-list">
              ${items
                .map(
                  ({ meta, info }) => `
                <div class="class-card">
                  <div class="class-info">
                    <div class="class-title-row">
                      <span class="badge badge-${info.difficulty}">${info.difficulty.toUpperCase()}</span>
                      <span style="font-size:0.82rem; color:var(--text-muted);">${escapeHtml(info.sourceTitle)}</span>
                      <span style="font-size:0.78rem; color:#fca5a5;">Missed ${meta.wrong_count}×</span>
                    </div>
                    <p style="font-weight:600; font-size:0.94rem;">${escapeHtml(info.question.question)}</p>
                  </div>
                  <button class="btn-ghost btn-sm" data-resolve-mistake="${meta.question_id}">Mark Resolved</button>
                </div>`
                )
                .join("")}
            </div>`
      }
    `;
  }

  function renderLabView() {
    return `
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
          <div>
            <h2 style="font-size:1.12rem;">💻 Python PDSA Reference Templates</h2>
            <p style="font-size:0.84rem; color:var(--text-muted);">
              Inspect and copy key course algorithms to practice in IDLE, VS Code, or any Python interpreter on your device.
            </p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <select id="lab-template-select" class="btn-secondary btn-sm">
              <option value="">Load PDSA Template...</option>
              ${Object.keys(LAB_TEMPLATES)
                .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
                .join("")}
            </select>
            <button class="btn-primary btn-sm" id="btn-copy-code">📋 Copy Code</button>
          </div>
        </div>
        <textarea class="lab-editor" id="lab-editor" spellcheck="false">${escapeHtml(state.labCode)}</textarea>
      </div>
      <div class="card" style="border-color: rgba(245, 158, 11, 0.35);">
        <h3 style="font-size:0.94rem; margin-bottom:6px; color:#fcd34d;">🔒 Public Static Mode Notice</h3>
        <p style="font-size:0.86rem; color:var(--text-muted);">
          ${
            state.copyNotice
              ? `<strong style="color:#6ee7b7;">${escapeHtml(state.copyNotice)}</strong><br/>`
              : ""
          }
          Server-side Python execution is disabled in this public GitHub Pages version for security.
          Copy any snippet above and run it locally on your computer or phone Python app.
        </p>
      </div>
    `;
  }

  function renderActiveQuiz() {
    const aq = state.activeQuiz;
    if (aq.finished) {
      return renderQuizSummary(aq);
    }
    if (aq.mode === "mock_exam") {
      return renderMockExamQuestion(aq);
    }

    const q = aq.questions[aq.index];
    const letters = ["A", "B", "C", "D"];
    const pct = Math.round(((aq.index + (aq.submittedCurrent ? 1 : 0)) / aq.questions.length) * 100);

    return `
      <div class="quiz-shell">
        <div class="quiz-header">
          <div>
            <button class="btn-ghost btn-sm" id="btn-exit-quiz">← Back</button>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <span class="badge badge-${q.difficulty}">${q.difficulty.toUpperCase()}</span>
            <span class="timer-pill" id="quiz-timer-display">${
              aq.timeLimitSec != null
                ? `⏱ ${formatTime(Math.max(0, aq.timeLimitSec - aq.elapsedSec))}`
                : formatTime(aq.elapsedSec)
            }</span>
          </div>
        </div>

        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
            <div>
              <div style="font-size:0.8rem; color:var(--text-muted);">${escapeHtml(aq.title)} • ${escapeHtml(aq.subtitle)}</div>
              <div style="font-size:0.86rem; font-weight:700; margin-top:2px;">Question ${aq.index + 1} of ${aq.questions.length}</div>
            </div>
            ${
              q.code
                ? `<button class="btn-ghost btn-sm" id="btn-open-in-lab">💻 View in Code Lab</button>`
                : ""
            }
          </div>
          <div class="progress-track" style="margin-bottom:16px;"><div class="progress-fill" style="width:${pct}%"></div></div>

          <h3 style="font-size:1.05rem; line-height:1.5;">${escapeHtml(q.question)}</h3>
          ${q.code ? `<pre class="code-block">${escapeHtml(q.code)}</pre>` : ""}

          <div class="options-list">
            ${q.shuffledOptions
              .map((opt, i) => {
                let cls = "option-btn";
                if (aq.submittedCurrent) {
                  if (i === q.correctShuffledIndex) cls += " correct";
                  else if (i === aq.selectedIndex) cls += " wrong";
                } else if (i === aq.selectedIndex) {
                  cls += " selected";
                }
                return `
                  <button class="${cls}" ${aq.submittedCurrent ? "disabled" : ""} data-select-opt="${i}">
                    <span class="option-letter">${letters[i]}</span>
                    <span>${escapeHtml(opt)}</span>
                  </button>`;
              })
              .join("")}
          </div>

          ${
            aq.submittedCurrent
              ? `
            <div class="feedback-box ${aq.selectedIndex === q.correctShuffledIndex ? "ok" : "bad"}">
              <strong style="color:${aq.selectedIndex === q.correctShuffledIndex ? "#6ee7b7" : "#fca5a5"};">
                ${aq.selectedIndex === q.correctShuffledIndex ? "✓ Correct!" : "✗ Incorrect"}
              </strong>
              <p style="margin-top:6px; font-size:0.9rem;">${escapeHtml(q.explanation)}</p>
              ${
                q.certificationTip
                  ? `<div class="cert-tip"><strong>Certification Tip:</strong> ${escapeHtml(q.certificationTip)}</div>`
                  : ""
              }
            </div>`
              : ""
          }

          <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:18px;">
            ${
              !aq.submittedCurrent
                ? `<button class="btn-primary" id="btn-submit-answer" ${aq.selectedIndex === null ? "disabled" : ""}>Check Answer</button>`
                : `<button class="btn-primary" id="btn-next-question">${
                    aq.index + 1 < aq.questions.length ? "Next Question →" : "Finish & Save →"
                  }</button>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderMockExamQuestion(aq) {
    const q = aq.questions[aq.index];
    const letters = ["A", "B", "C", "D"];
    const selected = aq.userSelections[aq.index];
    const answeredCount = aq.userSelections.filter((x) => x !== null).length;

    return `
      <div class="quiz-shell">
        <div class="quiz-header">
          <button class="btn-ghost btn-sm" id="btn-exit-quiz">← Exit Exam</button>
          <div style="display:flex; gap:8px; align-items:center;">
            <span class="badge badge-${q.difficulty}">Week ${q.week} • ${q.difficulty.toUpperCase()}</span>
            <span class="timer-pill" id="quiz-timer-display">⏱ ${formatTime(Math.max(0, aq.timeLimitSec - aq.elapsedSec))}</span>
          </div>
        </div>

        <div class="card">
          <div style="font-size:0.82rem; color:var(--text-muted); margin-bottom:10px;">
            Question ${aq.index + 1} / ${aq.questions.length} • Answered: ${answeredCount}/${aq.questions.length}
          </div>
          <div class="palette-grid" style="margin-bottom:16px;">
            ${aq.questions
              .map(
                (_, i) => `
              <button class="pal-dot ${i === aq.index ? "current" : ""} ${aq.userSelections[i] !== null ? "answered" : ""}" data-jump-mock="${i}">
                ${i + 1}
              </button>`
              )
              .join("")}
          </div>

          <h3 style="font-size:1.05rem;">${escapeHtml(q.question)}</h3>
          ${q.code ? `<pre class="code-block">${escapeHtml(q.code)}</pre>` : ""}

          <div class="options-list">
            ${q.shuffledOptions
              .map(
                (opt, i) => `
              <button class="option-btn ${selected === i ? "selected" : ""}" data-mock-opt="${i}">
                <span class="option-letter">${letters[i]}</span>
                <span>${escapeHtml(opt)}</span>
              </button>`
              )
              .join("")}
          </div>

          <div style="display:flex; justify-content:space-between; gap:10px; margin-top:18px; flex-wrap:wrap;">
            <div style="display:flex; gap:8px;">
              <button class="btn-secondary" id="btn-mock-prev" ${aq.index === 0 ? "disabled" : ""}>← Prev</button>
              <button class="btn-secondary" id="btn-mock-next" ${aq.index + 1 === aq.questions.length ? "disabled" : ""}>Next →</button>
            </div>
            <button class="btn-primary" id="btn-mock-finish">Submit Mock Exam</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderQuizSummary(aq) {
    if (aq.mode === "mock_exam" && aq.mockSummary) {
      const { score, total, pct, byWeek, byDiff } = aq.mockSummary;
      const passed = pct >= 40;
      return `
        <div class="quiz-shell">
          <div class="card">
            <h2 style="font-size:1.35rem; margin-bottom:6px;">🎓 Mock Exam Results</h2>
            <p style="color:var(--text-muted); margin-bottom:16px;">Time spent: ${formatTime(aq.elapsedSec)}</p>
            <div style="display:flex; align-items:center; gap:14px; margin-bottom:18px; flex-wrap:wrap;">
              <span class="stat-value">${score} / ${total} (${pct}%)</span>
              <span class="badge ${passed ? "badge-easy" : "badge-hard"}">
                ${passed ? "✓ Passed NPTEL 40% Exam Cutoff" : "Below 40% Cutoff — Review Weak Weeks"}
              </span>
            </div>

            <div class="grid-2" style="margin-bottom:18px;">
              <div class="card" style="background:var(--bg-elevated); padding:14px;">
                <h4 style="margin-bottom:8px;">By Difficulty (Successive Tiers)</h4>
                ${["easy", "medium", "hard"]
                  .map((d) => {
                    const [c, t] = byDiff[d];
                    return `<div style="display:flex; justify-content:space-between; margin-bottom:6px;">
                      <span class="badge badge-${d}">${d.toUpperCase()}</span>
                      <strong>${c} / ${t}</strong>
                    </div>`;
                  })
                  .join("")}
              </div>
              <div class="card" style="background:var(--bg-elevated); padding:14px;">
                <h4 style="margin-bottom:8px;">By Week</h4>
                ${Object.keys(byWeek)
                  .sort((a, b) => Number(a) - Number(b))
                  .map((wk) => {
                    const [c, t] = byWeek[wk];
                    return `<div style="display:flex; justify-content:space-between; font-size:0.88rem; margin-bottom:4px;">
                      <span>Week ${wk}</span>
                      <strong>${c} / ${t}</strong>
                    </div>`;
                  })
                  .join("")}
              </div>
            </div>

            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              <button class="btn-primary" id="btn-exit-quiz">Done</button>
              <button class="btn-secondary" id="btn-go-mistakes">Review Missed Questions</button>
            </div>
          </div>
        </div>
      `;
    }

    const score = aq.answers.filter((a) => a.isCorrect).length;
    const total = aq.questions.length;
    const pct = Math.round((score / total) * 100);
    const passed = pct >= PASS_THRESHOLD;
    const nextTier = aq.difficulty === "easy" ? "medium" : aq.difficulty === "medium" ? "hard" : null;

    return `
      <div class="quiz-shell">
        <div class="card">
          <h2 style="font-size:1.3rem; margin-bottom:6px;">${escapeHtml(aq.title)}</h2>
          <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:16px;">${escapeHtml(aq.subtitle)} • Completed in ${formatTime(aq.elapsedSec)}</p>
          <div style="display:flex; align-items:center; gap:14px; margin-bottom:16px; flex-wrap:wrap;">
            <span class="stat-value">${score} / ${total} (${pct}%)</span>
            <span class="badge ${passed ? "badge-easy" : "badge-medium"}">
              ${passed ? "✓ Level Cleared!" : `Score ≥ ${PASS_THRESHOLD}% to advance`}
            </span>
          </div>

          ${
            aq.mode === "single_tier" && passed && nextTier
              ? `<p style="color:#6ee7b7; margin-bottom:16px; font-weight:600;">
                  🔓 ${nextTier.toUpperCase()} level is now unlocked! Ready for harder questions?
                </p>`
              : ""
          }

          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            ${
              aq.mode === "single_tier" && passed && nextTier
                ? `<button class="btn-primary" id="btn-advance-next-tier" data-next-tier="${nextTier}">Continue to ${nextTier.toUpperCase()} →</button>`
                : ""
            }
            <button class="btn-secondary" id="btn-retry-quiz">↻ Retry</button>
            <button class="btn-ghost" id="btn-exit-quiz">← Back to Course</button>
          </div>
        </div>
      </div>
    `;
  }

  // ---------- Render & Event Binding ----------
  function updateMistakeBadge() {
    const el = document.getElementById("mistake-badge");
    if (!el) return;
    const count = state.progress.mistakes.length;
    el.textContent = String(count);
    el.classList.toggle("hidden", count === 0);
  }

  function render() {
    document.getElementById("top-xp-chip").textContent = `XP: ${computeXP()}`;
    updateMistakeBadge();

    const titles = {
      dashboard: "Dashboard",
      classes: "All 45 Course Classes",
      weekend: "Weekend Quizzes",
      certification: "Certification Mock Exam",
      mistakes: "Mistake Review",
      lab: "Python Reference Templates"
    };
    document.getElementById("page-title").textContent = state.activeQuiz
      ? "Quiz Session"
      : titles[state.view] || "PDSA Mastery";

    document.querySelectorAll(".nav-btn, .bnav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === state.view);
    });

    const strictToggle = document.getElementById("strict-mode-toggle");
    if (strictToggle) strictToggle.checked = state.strictMode;

    const main = document.getElementById("main-content");
    if (state.activeQuiz) {
      main.innerHTML = renderActiveQuiz();
    } else if (state.view === "dashboard") {
      main.innerHTML = renderDashboard();
    } else if (state.view === "classes") {
      main.innerHTML = renderClassesView();
    } else if (state.view === "weekend") {
      main.innerHTML = renderWeekendView();
    } else if (state.view === "certification") {
      main.innerHTML = renderCertificationView();
    } else if (state.view === "mistakes") {
      main.innerHTML = renderMistakesView();
    } else if (state.view === "lab") {
      main.innerHTML = renderLabView();
    }

    bindDynamicEvents();
  }

  function bindDynamicEvents() {
    document.querySelectorAll("[data-goto]").forEach((el) => {
      el.onclick = () => {
        state.activeQuiz = null;
        stopQuizTimer();
        state.view = el.dataset.goto;
        render();
      };
    });

    document.querySelectorAll("[data-open-week]").forEach((el) => {
      el.onclick = () => {
        state.selectedWeek = Number(el.dataset.openWeek);
        state.view = "classes";
        render();
      };
    });

    document.querySelectorAll("[data-select-week]").forEach((el) => {
      el.onclick = () => {
        state.selectedWeek = Number(el.dataset.selectWeek);
        render();
      };
    });

    const btnCheat = document.getElementById("btn-toggle-cheatsheet");
    if (btnCheat) {
      btnCheat.onclick = () => {
        state.showCheatSheet = !state.showCheatSheet;
        render();
      };
    }

    const btnRec = document.getElementById("btn-start-next-rec");
    if (btnRec) {
      btnRec.onclick = () => {
        const rec = getNextRecommendedClass();
        if (rec) {
          state.selectedWeek = rec.week;
          state.view = "classes";
          startClassTierQuiz(rec.week, rec.cls.id, rec.tier);
        }
      };
    }

    const dashStrict = document.getElementById("dash-strict-toggle");
    if (dashStrict) {
      dashStrict.onchange = (e) => {
        state.strictMode = e.target.checked;
        localStorage.setItem(STRICT_MODE_KEY, String(state.strictMode));
        render();
      };
    }

    const btnReset = document.getElementById("btn-reset-progress");
    if (btnReset) {
      btnReset.onclick = () => {
        if (!confirm("Reset your quiz progress, mistakes, and mock exam scores in this browser?")) return;
        resetProgress();
        render();
      };
    }

    document.querySelectorAll("[data-class-quiz]").forEach((btn) => {
      btn.onclick = () => {
        startClassTierQuiz(state.selectedWeek, btn.dataset.classQuiz, btn.dataset.diff);
      };
    });

    document.querySelectorAll("[data-weekend-tier]").forEach((btn) => {
      btn.onclick = () => {
        startWeekendTierQuiz(Number(btn.dataset.weekendTier), btn.dataset.diff);
      };
    });

    document.querySelectorAll("[data-start-weekend-full]").forEach((btn) => {
      btn.onclick = () => {
        startFullAscendingWeekendQuiz(Number(btn.dataset.startWeekendFull));
      };
    });

    document.querySelectorAll("[data-start-mock]").forEach((btn) => {
      btn.onclick = () => startCertificationMock(Number(btn.dataset.startMock));
    });

    const btnDrill = document.getElementById("btn-drill-mistakes");
    if (btnDrill) btnDrill.onclick = startMistakeDrill;

    document.querySelectorAll("[data-resolve-mistake]").forEach((btn) => {
      btn.onclick = () => {
        resolveMistake(btn.dataset.resolveMistake);
        render();
      };
    });

    document.querySelectorAll("[data-select-opt]").forEach((btn) => {
      btn.onclick = () => {
        if (!state.activeQuiz || state.activeQuiz.submittedCurrent) return;
        state.activeQuiz.selectedIndex = Number(btn.dataset.selectOpt);
        render();
      };
    });

    const btnSubmit = document.getElementById("btn-submit-answer");
    if (btnSubmit) btnSubmit.onclick = submitCurrentQuizAnswer;

    const btnNext = document.getElementById("btn-next-question");
    if (btnNext) btnNext.onclick = nextQuizQuestion;

    const btnExit = document.getElementById("btn-exit-quiz");
    if (btnExit) {
      btnExit.onclick = () => {
        state.activeQuiz = null;
        stopQuizTimer();
        render();
      };
    }

    const btnRetry = document.getElementById("btn-retry-quiz");
    if (btnRetry && state.activeQuiz) {
      btnRetry.onclick = () => {
        const aq = state.activeQuiz;
        if (aq.quizType === "class") startClassTierQuiz(aq.week, aq.quizId, aq.difficulty);
        else if (aq.mode === "ascending_ladder") startFullAscendingWeekendQuiz(aq.week);
        else if (aq.quizType === "weekend") startWeekendTierQuiz(aq.week, aq.difficulty);
        else if (aq.mode === "mistake_drill") startMistakeDrill();
      };
    }

    const btnAdvance = document.getElementById("btn-advance-next-tier");
    if (btnAdvance && state.activeQuiz) {
      btnAdvance.onclick = () => {
        const aq = state.activeQuiz;
        const nextTier = btnAdvance.dataset.nextTier;
        if (aq.quizType === "class") startClassTierQuiz(aq.week, aq.quizId, nextTier);
        else if (aq.quizType === "weekend") startWeekendTierQuiz(aq.week, nextTier);
      };
    }

    const btnGoMistakes = document.getElementById("btn-go-mistakes");
    if (btnGoMistakes) {
      btnGoMistakes.onclick = () => {
        state.activeQuiz = null;
        state.view = "mistakes";
        render();
      };
    }

    const btnOpenInLab = document.getElementById("btn-open-in-lab");
    if (btnOpenInLab && state.activeQuiz) {
      btnOpenInLab.onclick = () => {
        const q = state.activeQuiz.questions[state.activeQuiz.index];
        state.labCode = q.code || "";
        state.copyNotice = "";
        state.activeQuiz = null;
        stopQuizTimer();
        state.view = "lab";
        render();
      };
    }

    document.querySelectorAll("[data-jump-mock]").forEach((btn) => {
      btn.onclick = () => {
        state.activeQuiz.index = Number(btn.dataset.jumpMock);
        render();
      };
    });

    document.querySelectorAll("[data-mock-opt]").forEach((btn) => {
      btn.onclick = () => {
        state.activeQuiz.userSelections[state.activeQuiz.index] = Number(btn.dataset.mockOpt);
        render();
      };
    });

    const btnMockPrev = document.getElementById("btn-mock-prev");
    if (btnMockPrev) {
      btnMockPrev.onclick = () => {
        if (state.activeQuiz.index > 0) {
          state.activeQuiz.index -= 1;
          render();
        }
      };
    }
    const btnMockNext = document.getElementById("btn-mock-next");
    if (btnMockNext) {
      btnMockNext.onclick = () => {
        if (state.activeQuiz.index + 1 < state.activeQuiz.questions.length) {
          state.activeQuiz.index += 1;
          render();
        }
      };
    }
    const btnMockFinish = document.getElementById("btn-mock-finish");
    if (btnMockFinish) btnMockFinish.onclick = finishMockExam;

    const labEditor = document.getElementById("lab-editor");
    if (labEditor) {
      labEditor.oninput = (e) => {
        state.labCode = e.target.value;
      };
    }
    const labTemplate = document.getElementById("lab-template-select");
    if (labTemplate) {
      labTemplate.onchange = (e) => {
        const name = e.target.value;
        if (name && LAB_TEMPLATES[name]) {
          state.labCode = LAB_TEMPLATES[name];
          state.copyNotice = "";
          render();
        }
      };
    }
    const btnCopyCode = document.getElementById("btn-copy-code");
    if (btnCopyCode) {
      btnCopyCode.onclick = async () => {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(state.labCode);
          } else {
            const ta = document.getElementById("lab-editor");
            ta.select();
            document.execCommand("copy");
          }
          state.copyNotice = "Code copied to clipboard!";
        } catch {
          state.copyNotice = "Select the code box and press Ctrl+C / Cmd+C to copy.";
        }
        render();
      };
    }
  }

  function openShareModal() {
    const shareUrl = window.location.href.split("#")[0];
    document.getElementById("modal-title").textContent = "🔗 Share & Mobile App";
    document.getElementById("modal-body").innerHTML = `
      <p style="font-size:0.9rem; color:var(--text-muted); margin-bottom:12px;">
        Share this link with your friends! Each visitor's quiz progress and XP are saved separately in their own browser.
      </p>
      <div class="code-block" style="text-align:center; font-size:0.92rem; color:#93c5fd;">${escapeHtml(shareUrl)}</div>
      <div style="display:flex; gap:10px; align-items:center; margin-top:12px;">
        <button class="btn-primary btn-sm" id="btn-copy-share-url">📋 Copy Link</button>
        <span id="share-copy-status" style="font-size:0.84rem; color:#6ee7b7;"></span>
      </div>
      <p style="font-size:0.84rem; color:var(--text-muted); margin-top:12px;">
        <strong>Mobile Tip:</strong> On Android Chrome tap <em>"Add to Home screen"</em> (or iOS Safari Share → <em>"Add to Home Screen"</em>) to install it like a phone app.
      </p>
    `;
    document.getElementById("modal-backdrop").classList.remove("hidden");
    const copyBtn = document.getElementById("btn-copy-share-url");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const status = document.getElementById("share-copy-status");
        try {
          await navigator.clipboard.writeText(shareUrl);
          if (status) status.textContent = "Copied!";
        } catch {
          if (status) status.textContent = "Copy the URL above manually.";
        }
      };
    }
  }

  function setupShellListeners() {
    document.querySelectorAll(".nav-btn, .bnav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeQuiz = null;
        stopQuizTimer();
        state.view = btn.dataset.view;
        render();
      });
    });

    document.getElementById("strict-mode-toggle").addEventListener("change", (e) => {
      state.strictMode = e.target.checked;
      localStorage.setItem(STRICT_MODE_KEY, String(state.strictMode));
      render();
    });

    document.getElementById("btn-mobile-link").addEventListener("click", openShareModal);
    document.getElementById("btn-mobile-link-top").addEventListener("click", openShareModal);
    document.getElementById("modal-close").addEventListener("click", () => {
      document.getElementById("modal-backdrop").classList.add("hidden");
    });
    document.getElementById("modal-backdrop").addEventListener("click", (e) => {
      if (e.target.id === "modal-backdrop") {
        document.getElementById("modal-backdrop").classList.add("hidden");
      }
    });
  }

  async function init() {
    setupShellListeners();
    try {
      await fetchInitialData();
    } catch (err) {
      document.getElementById("main-content").innerHTML = `
        <div class="card">
          <h2>Could not load course data</h2>
          <p style="color:var(--text-muted); margin-top:8px;">
            Make sure this site is served over HTTP/HTTPS (such as GitHub Pages) and the <code>data/week1.json</code>–<code>week8.json</code> files are present.
          </p>
        </div>`;
      return;
    }
    render();
  }

  init();
})();
