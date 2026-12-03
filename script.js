// ============================================================
// 1. CONFIGURATION (यहाँ अपनी Google Apps Script Web App URL डालें)
// ============================================================
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzEOdHfsZblVgtz6mfO6rbMU2qef7foUKrUe7aUX5pZb74NpAAzCo4EjFTX5RI5aNOf/exec";

// ऐप की ग्लोबल स्टेट
let appState = {
  user: null,
  buttons: [],
  commonLinks: {},
  centerName: "Coaching Center",
  soundEnabled: true,
  quizData: [],
  userAnswers: {},
  currentQIndex: 0,
  marksPerQuestion: 1,
  timerInterval: null,
  elapsedSeconds: 0,
  isCountdown: false,
  remainingSeconds: 0,
  activeQuizName: ""
};

// ============================================================
// 2. SOUND ENGINE & CUSTOM TOAST ALERTS
// ============================================================
function playClickSound() {
  if (!appState.soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(620, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.06);
  } catch (e) {}
}

function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = "custom-toast";
  if (type === "error") toast.style.borderLeftColor = "#ef4444";
  if (type === "success") toast.style.borderLeftColor = "#10b981";
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

// ============================================================
// 3. PAPAPARSE HELPER & AUTHENTICATED BACKEND REQUESTS
// ============================================================
function parseRowsWithPapa(rawRows) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];
  const csvText = Papa.unparse(rawRows, { skipEmptyLines: true });
  const parsed = Papa.parse(csvText, { skipEmptyLines: true });
  return parsed.data || [];
}

async function postToBackend(payload) {
  if (!appState.user) {
    throw new Error("लॉगिन आवश्यक है।");
  }
  const body = {
    username: appState.user.name,
    password: appState.user.password,
    course: appState.user.course,
    ...payload
  };
  const response = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    body: JSON.stringify(body)
  });
  return await response.json();
}

// ============================================================
// 4. LOGIN & INITIALIZATION
// ============================================================
document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  playClickSound();

  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value.trim();
  const course = document.getElementById("loginCourse").value.trim();
  const btn = document.getElementById("loginSubmitBtn");

  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> जांच हो रही है...`;

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ action: "login", username, password, course })
    });
    const result = await response.json();

    if (result.status !== "success") {
      showToast(result.message || "लॉगिन विफल रहा!", "error");
      btn.disabled = false;
      btn.innerHTML = `<span>लॉगिन करें</span> <i class="fa-solid fa-arrow-right"></i>`;
      return;
    }

    appState.user = {
      name: result.user.name,
      password: password,
      course: result.user.course
    };
    appState.buttons = result.buttons || [];
    appState.commonLinks = result.commonLinks || {};

    sessionStorage.setItem("examAppSession", JSON.stringify({
      user: appState.user,
      buttons: appState.buttons,
      commonLinks: appState.commonLinks
    }));

    showToast("लॉगिन सफल!", "success");
    initializeAppShell();
  } catch (err) {
    showToast("सर्वर से संपर्क नहीं हो पाया। API URL जांचें।", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<span>लॉगिन करें</span> <i class="fa-solid fa-arrow-right"></i>`;
  }
});

async function initializeAppShell() {
  document.getElementById("loginSection").classList.add("hidden");
  document.getElementById("appShell").classList.remove("hidden");

  document.getElementById("profileUserName").textContent = appState.user.name;
  document.getElementById("profileUserCourse").textContent = appState.user.course;
  document.getElementById("testCourseBadge").textContent = appState.user.course;

  const savedAvatar = localStorage.getItem(`avatar_${appState.user.name}`);
  if (savedAvatar) document.getElementById("profileImage").src = savedAvatar;

  renderQuizButtons();
  await loadAllHomeData();
}

// ============================================================
// 5. HOME TAB: CENTER DETAILS, RANK SYSTEM & PAPER MARKS
// ============================================================
async function loadAllHomeData() {
  try {
    const res = await postToBackend({ action: "getHomeData" });
    if (res.status !== "success") {
      showToast(res.message || "होम डेटा लोड नहीं हो सका।", "error");
      return;
    }

    appState.centerName = res.centerName || "Coaching Center";
    document.getElementById("headerCenterName").textContent = appState.centerName;
    document.getElementById("profileCenterName").textContent = appState.centerName;

    const facContainer = document.getElementById("facilitiesContainer");
    const facilities = res.facilities || [];
    if (facilities.length > 0) {
      facContainer.innerHTML = facilities.map(f => `
        <div class="facility-item">
          <strong>${f.title}</strong>
          <p style="font-size:0.85rem; color:var(--text-muted); margin-top:4px;">${f.desc}</p>
        </div>
      `).join("");
    } else {
      facContainer.innerHTML = `<p class="loading-text">कोई सुविधा दर्ज नहीं है।</p>`;
    }

    renderGkRankLeaderboard(parseRowsWithPapa(res.rankRows));

    if (res.paperTitle) {
      document.getElementById("paperMarksTitle").textContent = res.paperTitle;
    }
    renderPaperMarksTable(parseRowsWithPapa(res.paperRows));
  } catch (e) {
    showToast("होम डेटा प्राप्त करने में त्रुटि आई।", "error");
  }
}

function renderGkRankLeaderboard(rows) {
  const container = document.getElementById("rankListContainer");
  if (!rows || rows.length <= 1) {
    container.innerHTML = `<p class="loading-text">अभी तक कोई क्विज़ रिकॉर्ड नहीं है।</p>`;
    return;
  }

  const studentMap = {};
  for (let i = 1; i < rows.length; i++) {
    const name = String(rows[i][0] || "").trim();
    const course = String(rows[i][1] || "").trim();
    const marks = parseFloat(rows[i][3]) || 0;
    const totalMarks = parseFloat(rows[i][4]) || 0;
    if (!name) continue;

    const key = `${name.toLowerCase()}_${course.toLowerCase()}`;
    if (!studentMap[key]) {
      studentMap[key] = { name, course, scored: 0, total: 0, quizzesPlayed: 0 };
    }
    studentMap[key].scored += marks;
    studentMap[key].total += totalMarks;
    studentMap[key].quizzesPlayed += 1;
  }

  const rankedList = Object.values(studentMap).sort((a, b) => b.scored - a.scored);
  if (rankedList.length === 0) {
    container.innerHTML = `<p class="loading-text">अभी तक कोई क्विज़ रिकॉर्ड नहीं है।</p>`;
    return;
  }

  container.innerHTML = rankedList.map((st, idx) => `
    <div class="rank-item top-${idx + 1}">
      <div class="rank-left">
        <div class="rank-badge">#${idx + 1}</div>
        <div>
          <strong>${st.name}</strong> <small>(${st.course})</small>
          <div style="font-size:0.78rem; color:var(--text-muted);">खेले गए क्विज़: ${st.quizzesPlayed}</div>
        </div>
      </div>
      <div style="text-align:right;">
        <strong style="color:var(--primary);">${st.scored}</strong>
        <div style="font-size:0.75rem; color:var(--text-muted);">कुल अंक</div>
      </div>
    </div>
  `).join("");
}

function renderPaperMarksTable(rows) {
  const tbody = document.getElementById("paperMarksBody");
  if (!rows || rows.length <= 2) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center">कोई पेपर परिणाम उपलब्ध नहीं है।</td></tr>`;
    return;
  }

  let html = "";
  for (let i = 2; i < rows.length; i++) {
    const name = String(rows[i][0] || "").trim();
    const course = String(rows[i][1] || "").trim();
    const obt = parseFloat(rows[i][2]) || 0;
    const max = parseFloat(rows[i][3]) || 0;
    if (!name) continue;

    const percent = max > 0 ? ((obt / max) * 100).toFixed(1) : "0.0";
    const grade = calculateGrade(parseFloat(percent));

    html += `
      <tr>
        <td><strong>${name}</strong></td>
        <td>${course}</td>
        <td>${max}</td>
        <td>${obt}</td>
        <td>${percent}%</td>
        <td><strong>${grade}</strong></td>
      </tr>`;
  }

  tbody.innerHTML = html || `<tr><td colspan="6" class="text-center">कोई पेपर परिणाम उपलब्ध नहीं है।</td></tr>`;
}

function calculateGrade(pct) {
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C";
  if (pct >= 33) return "D";
  return "F";
}

// ============================================================
// 6. TEST TAB: BUTTONS & ON-DEMAND QUIZ ENGINE
// ============================================================
function renderQuizButtons() {
  const grid = document.getElementById("quizButtonsGrid");
  if (!appState.buttons || appState.buttons.length === 0) {
    grid.innerHTML = `<p class="loading-text">आपके कोर्स के लिए कोई टेस्ट उपलब्ध नहीं है।</p>`;
    return;
  }

  grid.innerHTML = appState.buttons.map((btn, index) => `
    <button class="quiz-launch-btn" onclick="startQuizFromButton(${index})">
      <span><i class="fa-solid fa-play-circle text-primary"></i> &nbsp;${btn.name}</span>
      <i class="fa-solid fa-chevron-right"></i>
    </button>
  `).join("");
}

async function startQuizFromButton(btnIndex) {
  playClickSound();
  const btnObj = appState.buttons[btnIndex];
  showToast(`${btnObj.name} लोड हो रहा है...`);

  try {
    const res = await postToBackend({
      action: "getQuizData",
      buttonName: btnObj.name,
      buttonLink: btnObj.link
    });

    if (res.status !== "success") {
      showToast(res.message || "क्विज़ डेटा लोड नहीं हो सका!", "error");
      return;
    }

    const rows = parseRowsWithPapa(res.rows);
    appState.marksPerQuestion = parseFloat(rows[0]?.[1]) || 1;
    const rawTimeout = String(rows[0]?.[3] || "").trim();

    const questions = [];
    for (let i = 2; i < rows.length; i++) {
      if (!rows[i][0]) continue;
      questions.push({
        question: String(rows[i][0]).trim(),
        options: [
          String(rows[i][1] || "").trim(),
          String(rows[i][2] || "").trim(),
          String(rows[i][3] || "").trim(),
          String(rows[i][4] || "").trim()
        ],
        answerIndex: (parseInt(rows[i][5], 10) || 1) - 1,
        facts: String(rows[i][6] || "कोई अतिरिक्त तथ्य उपलब्ध नहीं है।").trim()
      });
    }

    if (questions.length === 0) {
      showToast("इस शीट में कोई प्रश्न नहीं मिला!", "error");
      return;
    }

    appState.quizData = questions;
    appState.userAnswers = {};
    appState.currentQIndex = 0;
    appState.activeQuizName = btnObj.name;

    document.getElementById("quizSelectionView").classList.add("hidden");
    document.getElementById("activeQuizView").classList.remove("hidden");
    document.getElementById("activeQuizName").textContent = btnObj.name;
    document.getElementById("submitQuizBtn").classList.add("hidden");

    setupQuizTimer(rawTimeout);
    renderQuestionPalette();
    renderCurrentQuestion();
  } catch (e) {
    showToast("क्विज़ डेटा लोड करने में त्रुटि!", "error");
  }
}

function setupQuizTimer(rawTimeout) {
  clearInterval(appState.timerInterval);
  appState.elapsedSeconds = 0;

  let totalLimitSeconds = 0;
  if (rawTimeout) {
    const parts = rawTimeout.split(/[:,]/).map(n => parseInt(n.trim(), 10) || 0);
    if (parts.length === 3) {
      totalLimitSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
      totalLimitSeconds = parts[0] * 60 + parts[1];
    } else if (parts.length === 1) {
      totalLimitSeconds = parts[0] * 60;
    }
  }

  if (totalLimitSeconds > 0) {
    appState.isCountdown = true;
    appState.remainingSeconds = totalLimitSeconds;
    updateTimerUI(appState.remainingSeconds);

    appState.timerInterval = setInterval(() => {
      appState.elapsedSeconds++;
      appState.remainingSeconds--;
      updateTimerUI(appState.remainingSeconds);

      if (appState.remainingSeconds <= 0) {
        clearInterval(appState.timerInterval);
        showToast("समय समाप्त! टेस्ट ऑटो-सबमिट हो रहा है...", "info");
        submitQuiz(true);
      }
    }, 1000);
  } else {
    appState.isCountdown = false;
    appState.elapsedSeconds = 1;
    updateTimerUI(appState.elapsedSeconds);

    appState.timerInterval = setInterval(() => {
      appState.elapsedSeconds++;
      updateTimerUI(appState.elapsedSeconds);
    }, 1000);
  }
}

function updateTimerUI(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  document.getElementById("quizTimerDisplay").textContent = `${m}:${s}`;
}

function renderQuestionPalette() {
  const palette = document.getElementById("questionPalette");
  palette.innerHTML = appState.quizData.map((_, idx) => {
    const isAnswered = appState.userAnswers[idx] !== undefined ? "answered" : "";
    const isActive = idx === appState.currentQIndex ? "active" : "";
    return `<button class="q-num-btn ${isAnswered} ${isActive}" onclick="jumpToQuestion(${idx})">${idx + 1}</button>`;
  }).join("");
}

function jumpToQuestion(idx) {
  playClickSound();
  appState.currentQIndex = idx;
  renderQuestionPalette();
  renderCurrentQuestion();
}

function renderCurrentQuestion() {
  const qObj = appState.quizData[appState.currentQIndex];
  document.getElementById("questionText").textContent = `Q${appState.currentQIndex + 1}. ${qObj.question}`;

  const optContainer = document.getElementById("optionsContainer");
  optContainer.innerHTML = qObj.options.map((opt, oIdx) => {
    const selected = appState.userAnswers[appState.currentQIndex] === oIdx ? "selected" : "";
    return `
      <div class="option-card ${selected}" onclick="selectOption(${oIdx})">
        <strong>${String.fromCharCode(65 + oIdx)}.</strong>
        <span>${opt}</span>
      </div>`;
  }).join("");

  const answeredCount = Object.keys(appState.userAnswers).length;
  const submitBtn = document.getElementById("submitQuizBtn");
  if (answeredCount === appState.quizData.length) {
    submitBtn.classList.remove("hidden");
  } else {
    submitBtn.classList.add("hidden");
  }
}

function selectOption(optionIndex) {
  playClickSound();
  appState.userAnswers[appState.currentQIndex] = optionIndex;
  renderQuestionPalette();
  renderCurrentQuestion();
}

document.getElementById("prevQBtn").addEventListener("click", () => {
  if (appState.currentQIndex > 0) jumpToQuestion(appState.currentQIndex - 1);
});

document.getElementById("nextQBtn").addEventListener("click", () => {
  if (appState.currentQIndex < appState.quizData.length - 1) jumpToQuestion(appState.currentQIndex + 1);
});

document.getElementById("submitQuizBtn").addEventListener("click", () => {
  playClickSound();
  submitQuiz(false);
});

// ============================================================
// 7. SUBMIT QUIZ, SERVER-SIDE SAVE & RESULT POPUP + PNG CARD
// ============================================================
async function submitQuiz(isAutoSubmit) {
  clearInterval(appState.timerInterval);

  let correctCount = 0;
  let wrongCount = 0;

  appState.quizData.forEach((q, idx) => {
    const userAns = appState.userAnswers[idx];
    if (userAns === q.answerIndex) {
      correctCount++;
    } else {
      wrongCount++;
    }
  });

  const totalQuestions = appState.quizData.length;
  const obtainedMarks = correctCount * appState.marksPerQuestion;
  const totalMarks = totalQuestions * appState.marksPerQuestion;

  const mins = String(Math.floor(appState.elapsedSeconds / 60)).padStart(2, "0");
  const secs = String(appState.elapsedSeconds % 60).padStart(2, "0");
  const timeTakenStr = `${mins}:${secs}`;

  document.getElementById("cardCenterName").textContent = appState.centerName;
  document.getElementById("cardButtonName").textContent = appState.activeQuizName;
  document.getElementById("cardStudentName").textContent = appState.user.name;
  document.getElementById("cardCourseName").textContent = appState.user.course;
  document.getElementById("cardTotalQ").textContent = totalQuestions;
  document.getElementById("cardCorrectQ").textContent = correctCount;
  document.getElementById("cardWrongQ").textContent = wrongCount;
  document.getElementById("cardScore").textContent = `${obtainedMarks}/${totalMarks}`;
  document.getElementById("cardTimeTaken").textContent = `लिया गया समय: ${timeTakenStr}`;

  document.getElementById("resultModal").classList.remove("hidden");

  document.getElementById("activeQuizView").classList.add("hidden");
  document.getElementById("quizSelectionView").classList.remove("hidden");

  const now = new Date();
  const dateStr = now.toLocaleDateString("en-US");
  const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  try {
    // सर्वर पर असली मार्क्स कैलकुलेट कराने के लिए userAnswers भेजें
    const saveJson = await postToBackend({
      action: "saveGkMarks",
      buttonName: appState.activeQuizName,
      userAnswers: appState.userAnswers,
      date: dateStr,
      time: timeStr
    });

    if (saveJson.status === "success") {
      if (typeof saveJson.marks === "number" && typeof saveJson.totalMarks === "number") {
        document.getElementById("cardScore").textContent = `${saveJson.marks}/${saveJson.totalMarks}`;
      }
      showToast("आपका स्कोर GK Marks शीट में सुरक्षित सेव हो गया है!", "success");
      loadAllHomeData();
    } else {
      showToast(saveJson.message || "स्कोर सेव नहीं हो पाया।", "error");
    }
  } catch (e) {
    showToast("स्कोर सेव करते समय नेटवर्क/परमिशन त्रुटि आई।", "error");
  }
}

document.getElementById("btnPreviewQuiz").addEventListener("click", () => {
  playClickSound();
  const list = document.getElementById("previewListContainer");
  list.innerHTML = appState.quizData.map((q, idx) => {
    const uAns = appState.userAnswers[idx];
    const isRight = uAns === q.answerIndex;
    const userText = uAns !== undefined ? q.options[uAns] : "उत्तर नहीं दिया";
    const rightText = q.options[q.answerIndex];

    return `
      <div class="preview-item ${isRight ? "" : "wrong"}">
        <strong>Q${idx + 1}. ${q.question}</strong>
        <p style="margin-top:4px;">आपका उत्तर: <b>${userText}</b> ${isRight ? "✅" : "❌"}</p>
        ${!isRight ? `<p style="color:#10b981;">सही उत्तर: <b>${rightText}</b></p>` : ""}
        <p style="color:var(--text-muted); margin-top:4px;"><i class="fa-solid fa-lightbulb"></i> Fact: ${q.facts}</p>
      </div>`;
  }).join("");

  document.getElementById("previewModal").classList.remove("hidden");
});

document.getElementById("btnClosePreview").addEventListener("click", () => {
  playClickSound();
  document.getElementById("previewModal").classList.add("hidden");
});

document.getElementById("btnDownloadCard").addEventListener("click", async () => {
  playClickSound();
  const cardEl = document.getElementById("downloadableCard");
  const canvas = await html2canvas(cardEl, { scale: 2 });
  const link = document.createElement("a");
  link.download = `${appState.user.name}_${appState.activeQuizName}_Result.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  showToast("रिजल्ट कार्ड PNG डाउनलोड हो गया!", "success");
});

document.getElementById("btnCloseResultModal").addEventListener("click", () => {
  playClickSound();
  document.getElementById("resultModal").classList.add("hidden");
});

// ============================================================
// 8. NAVIGATION, THEME, SOUND & PROFILE PHOTO
// ============================================================
document.querySelectorAll(".nav-item").forEach(btn => {
  btn.addEventListener("click", () => {
    playClickSound();
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach(p => p.classList.add("hidden"));

    btn.classList.add("active");
    document.getElementById(btn.dataset.target).classList.remove("hidden");
  });
});

document.getElementById("themeToggleBtn").addEventListener("click", () => {
  playClickSound();
  const html = document.documentElement;
  const isDark = html.getAttribute("data-theme") === "dark";
  html.setAttribute("data-theme", isDark ? "light" : "dark");
  document.querySelector("#themeToggleBtn i").className = isDark ? "fa-solid fa-moon" : "fa-solid fa-sun";
});

document.getElementById("soundToggleBtn").addEventListener("click", () => {
  appState.soundEnabled = !appState.soundEnabled;
  if (appState.soundEnabled) playClickSound();
  document.querySelector("#soundToggleBtn i").className = appState.soundEnabled
    ? "fa-solid fa-volume-high"
    : "fa-solid fa-volume-xmark";
  document.getElementById("profileSoundStatus").textContent = appState.soundEnabled ? "ON" : "OFF";
  showToast(`क्लिक साउंड ${appState.soundEnabled ? "चालू" : "बंद"} किया गया`);
});

document.getElementById("avatarUploadInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById("profileImage").src = reader.result;
    localStorage.setItem(`avatar_${appState.user.name}`, reader.result);
    showToast("प्रोफाइल फोटो अपडेट हो गई!", "success");
  };
  reader.readAsDataURL(file);
});

document.getElementById("logoutBtn").addEventListener("click", () => {
  playClickSound();
  sessionStorage.removeItem("examAppSession");
  location.reload();
});

window.addEventListener("DOMContentLoaded", () => {
  const saved = sessionStorage.getItem("examAppSession");
  if (saved) {
    const parsed = JSON.parse(saved);
    appState.user = parsed.user;
    appState.buttons = parsed.buttons;
    appState.commonLinks = parsed.commonLinks;
    initializeAppShell();
  }
});

// टेस्ट बीच में छोड़कर वापस टेस्ट बटन स्क्रीन पर जाने के लिए
function exitQuizToSelection() {
  playClickSound();
  clearInterval(appState.timerInterval);
  appState.timerInterval = null;
  appState.quizData = [];
  appState.userAnswers = {};
  appState.currentQIndex = 0;

  document.getElementById("activeQuizView").classList.add("hidden");
  document.getElementById("quizSelectionView").classList.remove("hidden");
  showToast("आप टेस्ट लिस्ट स्क्रीन पर वापस आ गए हैं।");
}
