const codeInput = document.querySelector("#codeInput");
const analyzeBtn = document.querySelector("#analyzeBtn");
const clearBtn = document.querySelector("#clearBtn");
const formatBtn = document.querySelector("#formatBtn");
const copyReportBtn = document.querySelector("#copyReportBtn");
const results = document.querySelector("#results");
const issueTemplate = document.querySelector("#issueTemplate");

const counters = {
  syntax: document.querySelector("#syntaxCount"),
  runtime: document.querySelector("#runtimeCount"),
  logical: document.querySelector("#logicalCount"),
};

const sampleCodes = {
  blank: codeInput.value,
  syntax: `#include <stdio.h>

int main() {
    int score = 80
    if (score >= 50) {
        printf("pass\\n");
    return 0;
}`,
  runtime: `#include <stdio.h>

int main() {
    int a = 10;
    int b = 0;
    int list[3] = {1, 2, 3};

    printf("%d\\n", a / b);
    printf("%d\\n", list[5]);
    return 0;
}`,
  logical: `#include <stdio.h>

int main() {
    int i;
    int sum = 0;

    for (i = 1; i <= 10; i++);
    {
        sum = sum + i;
    }

    if (sum = 55) {
        printf("correct\\n");
    }
    return 0;
}`,
};

const issueText = {
  syntax: "Syntax Error",
  runtime: "Run-time Error",
  logical: "Logical Error",
};

analyzeBtn.addEventListener("click", () => renderIssues(analyzeCCode(codeInput.value)));
clearBtn.addEventListener("click", () => {
  codeInput.value = "";
  codeInput.focus();
});

formatBtn.addEventListener("click", () => {
  codeInput.value = formatC(codeInput.value);
  codeInput.focus();
});

copyReportBtn.addEventListener("click", async () => {
  const report = buildReport(analyzeCCode(codeInput.value));
  try {
    await navigator.clipboard.writeText(report);
    copyReportBtn.textContent = "คัดลอกแล้ว";
    setTimeout(() => (copyReportBtn.textContent = "คัดลอกรายงาน"), 1200);
  } catch {
    copyReportBtn.textContent = "คัดลอกไม่ได้";
    setTimeout(() => (copyReportBtn.textContent = "คัดลอกรายงาน"), 1200);
  }
});

document.querySelectorAll(".tab-button").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab-button").forEach((tab) => tab.classList.remove("active"));
    button.classList.add("active");
    codeInput.value = sampleCodes[button.dataset.sample];
    renderIssues(analyzeCCode(codeInput.value));
  });
});

function analyzeCCode(source) {
  const code = stripComments(source);
  const lines = code.split(/\r?\n/);
  const issues = [];
  const variables = new Map();
  const arrays = new Map();

  checkStructure(code, lines, issues);
  checkStatements(lines, issues, variables, arrays);
  checkMainFunction(code, issues);
  checkRuntime(lines, issues, variables, arrays);
  checkLogic(lines, issues, arrays);

  return dedupeIssues(issues).sort((a, b) => {
    if (a.line === b.line) return severityRank(a.type) - severityRank(b.type);
    if (a.line === 0) return 1;
    if (b.line === 0) return -1;
    return a.line - b.line;
  });
}

function checkStructure(code, lines, issues) {
  const pairs = [
    ["(", ")", "วงเล็บกลมไม่ครบ", "ตรวจจำนวน ( และ ) ให้เท่ากัน โดยเฉพาะใน if, for, while, printf และ scanf"],
    ["{", "}", "วงเล็บปีกกาไม่ครบ", "จับคู่ { กับ } ให้ครบ เพื่อบอกขอบเขตของฟังก์ชันหรือคำสั่งควบคุม"],
    ["[", "]", "วงเล็บเหลี่ยมไม่ครบ", "ตรวจการประกาศ array หรือการอ้าง index ให้มี ] ปิดเสมอ"],
  ];

  pairs.forEach(([open, close, title, fix]) => {
    const openCount = countChar(code, open);
    const closeCount = countChar(code, close);
    if (openCount !== closeCount) {
      issues.push({
        type: "syntax",
        line: findLikelyLine(lines, open, close),
        title,
        explain: `ครูนับแล้วพบ ${open} ${openCount} ตัว แต่ ${close} ${closeCount} ตัว โค้ดจึงอาจ compile ไม่ผ่าน`,
        fix,
      });
    }
  });
}

function checkStatements(lines, issues, variables, arrays) {
  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const text = line.trim();
    if (!text || isPreprocessor(text) || isBlockOnly(text) || isControlHeader(text) || isFunctionHeader(text)) return;

    collectDeclarations(text, variables, arrays);

    if (needsSemicolon(text)) {
      issues.push({
        type: "syntax",
        line: lineNo,
        title: "คำสั่งนี้น่าจะลืมเครื่องหมาย ;",
        explain: "ในภาษา C คำสั่งทั่วไปต้องจบด้วย ; ถ้าขาดไป compiler มักชี้ error ที่บรรทัดนี้หรือบรรทัดถัดไป",
        fix: "เติม ; ท้ายคำสั่ง เช่น int score = 80;",
      });
    }

    if (/scanf\s*\([^;]*%[^;]*,\s*[a-zA-Z_]\w*\s*\)/.test(text)) {
      issues.push({
        type: "runtime",
        line: lineNo,
        title: "scanf อาจลืมใส่ & หน้า变量",
        explain: "scanf ต้องรับที่อยู่ของตัวแปร ถ้าเขียน scanf(\"%d\", x) โปรแกรมอาจค้างหรือพังตอนรัน",
        fix: "แก้เป็น scanf(\"%d\", &x); ยกเว้นกรณีรับ string ด้วย char array",
      });
    }

    if (/gets\s*\(/.test(text)) {
      issues.push({
        type: "runtime",
        line: lineNo,
        title: "ใช้ gets เสี่ยง buffer overflow",
        explain: "gets ไม่รู้ขนาดพื้นที่ของ array จึงทำให้ข้อมูลล้นหน่วยความจำได้",
        fix: "ใช้ fgets(name, sizeof name, stdin); แล้วจัดการ newline เพิ่มเติม",
      });
    }
  });
}

function checkMainFunction(code, issues) {
  if (!/\b(int|void)\s+main\s*\(/.test(code)) {
    issues.push({
      type: "syntax",
      line: 0,
      title: "ยังไม่พบฟังก์ชัน main",
      explain: "โปรแกรม C ต้องมี main เป็นจุดเริ่มต้น ถ้าไม่มี ตัวแปลภาษาไม่รู้จะเริ่มรันจากตรงไหน",
      fix: "เพิ่ม int main() { ... return 0; } แล้ววางคำสั่งหลักไว้ด้านใน",
    });
  }
}

function checkRuntime(lines, issues, variables, arrays) {
  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const text = line.trim();
    const division = text.match(/\/\s*([a-zA-Z_]\w*|\d+)/);
    if (division) {
      const divisor = division[1];
      if (divisor === "0" || variables.get(divisor) === "0") {
        issues.push({
          type: "runtime",
          line: lineNo,
          title: "พบการหารด้วยศูนย์",
          explain: "การหารด้วย 0 ทำให้โปรแกรมหยุดหรือได้ผลลัพธ์ที่ไม่ถูกต้องตอนรัน",
          fix: "ตรวจค่า divisor ก่อนหาร เช่น if (b != 0) result = a / b; else แจ้งข้อผิดพลาด",
        });
      }
    }

    const indexAccess = [...text.matchAll(/\b([a-zA-Z_]\w*)\s*\[\s*(\d+)\s*\]/g)];
    indexAccess.forEach((match) => {
      const name = match[1];
      const usedIndex = Number(match[2]);
      const size = arrays.get(name);
      if (Number.isFinite(size) && usedIndex >= size) {
        issues.push({
          type: "runtime",
          line: lineNo,
          title: "index ของ array เกินขอบเขต",
          explain: `${name} มีขนาด ${size} ช่อง จึงใช้ index ได้ตั้งแต่ 0 ถึง ${size - 1} แต่บรรทัดนี้ใช้ ${usedIndex}`,
          fix: `เปลี่ยน index ให้อยู่ในช่วง 0..${size - 1} หรือเพิ่มขนาด array ให้เหมาะสม`,
        });
      }
    });

    if (/\b(null|NULL)\b/.test(text) && /\*\s*[a-zA-Z_]\w*|[a-zA-Z_]\w*\s*=\s*NULL/.test(text)) {
      issues.push({
        type: "runtime",
        line: lineNo,
        title: "ระวัง pointer เป็น NULL",
        explain: "ถ้า dereference pointer ที่เป็น NULL โปรแกรมจะ crash ได้",
        fix: "ตรวจ if (ptr != NULL) ก่อนใช้ *ptr หรือ ptr->field",
      });
    }
  });
}

function checkLogic(lines, issues, arrays) {
  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const text = line.trim();

    if (/\bif\s*\([^)]*[^=!<>]=[^=][^)]*\)/.test(text)) {
      issues.push({
        type: "logical",
        line: lineNo,
        title: "ใน if ใช้ = แทน == หรือไม่",
        explain: "เครื่องหมาย = คือการกำหนดค่า แต่ == คือการเปรียบเทียบ เงื่อนไขจึงอาจจริง/เท็จไม่ตรงที่คิด",
        fix: "ถ้าต้องการเปรียบเทียบให้ใช้ == เช่น if (sum == 55)",
      });
    }

    if (/\b(if|for|while)\s*\([^)]*\)\s*;\s*$/.test(text)) {
      issues.push({
        type: "logical",
        line: lineNo,
        title: "มี ; หลัง if/for/while",
        explain: "เครื่องหมาย ; หลังคำสั่งควบคุมทำให้ body กลายเป็นคำสั่งว่าง บล็อกถัดไปจึงไม่อยู่ใต้เงื่อนไขหรือลูป",
        fix: "ลบ ; หลังวงเล็บของ if/for/while แล้วให้บล็อก { ... } ตามมาติดกัน",
      });
    }

    if (/\bwhile\s*\(\s*1\s*\)/.test(text) || /\bfor\s*\(\s*;\s*;\s*\)/.test(text)) {
      issues.push({
        type: "logical",
        line: lineNo,
        title: "ลูปไม่มีเงื่อนไขหยุดชัดเจน",
        explain: "ลูปไม่รู้จบอาจตั้งใจใช้ได้ แต่ถ้าไม่มี break หรือการเปลี่ยนเงื่อนไข โปรแกรมจะค้าง",
        fix: "เพิ่มเงื่อนไขหยุด หรือใส่ break เมื่อทำงานครบตามที่ต้องการ",
      });
    }

    const forArray = text.match(/\bfor\s*\(\s*(?:int\s+)?(\w+)\s*=\s*0\s*;\s*\1\s*<=\s*(\d+)/);
    if (forArray) {
      const limit = Number(forArray[2]);
      arrays.forEach((size, name) => {
        if (limit >= size) {
          issues.push({
            type: "logical",
            line: lineNo,
            title: "ลูปอาจวนเกินขนาด array",
            explain: `ถ้าใช้ ${name}[i] ในลูปนี้ array ขนาด ${size} ควรวน i < ${size} ไม่ใช่ i <= ${limit}`,
            fix: `เปลี่ยนเงื่อนไขเป็น ${forArray[1]} < ${size} เพื่อไม่แตะ index นอกขอบเขต`,
          });
        }
      });
    }
  });
}

function collectDeclarations(text, variables, arrays) {
  const scalar = text.match(/\b(?:int|float|double|char|long|short)\s+([a-zA-Z_]\w*)\s*=\s*([^,;]+)/);
  if (scalar && !text.includes("[")) variables.set(scalar[1], scalar[2].trim());

  const array = text.match(/\b(?:int|float|double|char|long|short)\s+([a-zA-Z_]\w*)\s*\[\s*(\d+)\s*\]/);
  if (array) arrays.set(array[1], Number(array[2]));
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function countChar(text, char) {
  return [...text].filter((item) => item === char).length;
}

function findLikelyLine(lines, open, close) {
  let balance = 0;
  for (let i = 0; i < lines.length; i += 1) {
    for (const char of lines[i]) {
      if (char === open) balance += 1;
      if (char === close) balance -= 1;
    }
    if (balance < 0) return i + 1;
  }
  return Math.max(1, lines.findIndex((line) => line.includes(open) || line.includes(close)) + 1);
}

function isPreprocessor(text) {
  return text.startsWith("#");
}

function isBlockOnly(text) {
  return /^[{}]+;?$/.test(text);
}

function isControlHeader(text) {
  return /^(if|else|for|while|switch|do)\b.*[{:]?$/.test(text);
}

function isFunctionHeader(text) {
  return /^(int|void|float|double|char)\s+\w+\s*\([^;]*\)\s*\{?$/.test(text);
}

function needsSemicolon(text) {
  if (/[;{}]$/.test(text)) return false;
  if (/^(else|do)\b/.test(text)) return false;
  return /^(printf|scanf|return|break|continue|[a-zA-Z_]\w*\s*=|(?:int|float|double|char|long|short)\b)/.test(text);
}

function severityRank(type) {
  return { syntax: 0, runtime: 1, logical: 2 }[type] ?? 3;
}

function dedupeIssues(issues) {
  const seen = new Set();
  return issues.filter((issue) => {
    const key = `${issue.type}-${issue.line}-${issue.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function renderIssues(issues) {
  results.classList.remove("empty-state");
  results.innerHTML = "";

  const counts = { syntax: 0, runtime: 0, logical: 0 };
  issues.forEach((issue) => (counts[issue.type] += 1));

  Object.entries(counts).forEach(([type, count]) => {
    counters[type].textContent = count;
  });

  document.querySelector("#issueTotal").textContent = `${issues.length} จุด`;
  document.querySelector("#scoreValue").textContent = Math.max(0, 100 - issues.length * 12);
  document.querySelector("#scoreLabel").textContent = issues.length ? "คะแนนครู" : "เยี่ยมมาก";
  document.querySelector("#summaryTitle").textContent = issues.length
    ? `พบข้อควรแก้ ${issues.length} จุด`
    : "ไม่พบจุดผิดเด่นชัด";

  if (!issues.length) {
    results.classList.add("empty-state");
    results.innerHTML = "<p>ครูยังไม่เห็นข้อผิดพลาดเด่นชัดจากรูปแบบที่ตรวจได้ ลอง compile จริงอีกครั้งเพื่อยืนยันผลนะครับ</p>";
    return;
  }

  issues.forEach((issue) => {
    const node = issueTemplate.content.firstElementChild.cloneNode(true);
    node.classList.add(issue.type);
    node.querySelector(".badge").textContent = issueText[issue.type];
    node.querySelector(".line").textContent = issue.line ? `บรรทัด ${issue.line}` : "ทั้งโปรแกรม";
    node.querySelector("h3").textContent = issue.title;
    node.querySelector(".explain").textContent = issue.explain;
    node.querySelector(".fix-box p").textContent = issue.fix;
    results.appendChild(node);
  });
}

function buildReport(issues) {
  if (!issues.length) {
    return "C Code Debugger By Kru Takkin\nไม่พบจุดผิดเด่นชัดจากการตรวจเบื้องต้น";
  }

  return [
    "C Code Debugger By Kru Takkin",
    `พบข้อควรแก้ ${issues.length} จุด`,
    "",
    ...issues.map((issue, index) =>
      `${index + 1}. [${issueText[issue.type]}] ${issue.line ? `บรรทัด ${issue.line}` : "ทั้งโปรแกรม"} - ${issue.title}\nสาเหตุ: ${issue.explain}\nวิธีแก้: ${issue.fix}`
    ),
  ].join("\n");
}

function formatC(source) {
  let depth = 0;
  return source
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("}")) depth = Math.max(0, depth - 1);
      const formatted = `${"    ".repeat(depth)}${trimmed}`;
      if (trimmed.endsWith("{")) depth += 1;
      if (trimmed.endsWith("}") && !trimmed.startsWith("}")) depth = Math.max(0, depth - 1);
      return formatted;
    })
    .join("\n");
}

renderIssues(analyzeCCode(codeInput.value));
