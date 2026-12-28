// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function report({ revision, time, rows, url }) {
  const totals = ["pass", "fail", "error"].map(s => rows.filter(row => row.status === s).length);
  const cards = rows.map(row => `
    <article data-status="${row.status}">
      <div><strong>${row.status.toUpperCase()}</strong> ${row.device ? row.device + " · " + row.width + " × " + row.height : ""}</div>
      <h2>${escape(row.title)}</h2>
      <p>${escape(row.problems.join(" · ") || "量測項目通過")}</p>
      ${row.image ? `<a href="${row.image}"><img src="${row.image}" alt="${escape(row.id)}"></a>` : ""}
      <details><summary>量測資料</summary><pre>${escape(JSON.stringify(row, null, 2))}</pre></details>
    </article>`).join("");
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>GTEki · 場景驗收</title>
<style>
body{background:#101922;color:#eff4f7;margin:3vw;font:16px/1.5 system-ui}
header,p,small{color:#b8c9d6;overflow-wrap:anywhere}h1,h2{margin:.4em 0;color:white}h2{font-size:19px}
strong{color:#b1ed83}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:16px;margin-top:16px}
article{min-width:0;background:#1b2936;border-radius:14px;padding:18px}img{width:100%;max-height:62vh;object-fit:contain;background:#101922}
[data-status=fail] strong{color:#ff9d83}[data-status=error] strong{color:#ffd173}
summary,label,input{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
input:checked~section [data-status=pass]{display:none}
</style><header>GTEki / SCENE QA<h1>場景驗收</h1>
${escape(url)} · ${escape(revision)} · ${escape(time)}
<p>Chromium 軟體渲染與模擬視窗。只檢查指定標示和操作，字樣可讀性、美術品質及真機表現仍須人工判讀。</p>
<h2>${totals[0]} 通過　${totals[1]} 未通過　${totals[2]} 執行錯誤</h2></header>
<input type="checkbox" id="filter"><label for="filter">只看未通過和執行錯誤</label>
<section>${cards}</section></html>`;
}
