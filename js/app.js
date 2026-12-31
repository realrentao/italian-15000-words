/* ===== 意大利语单词随身背 · 互动学习站 ===== */
(function () {
  "use strict";

  var META = window.BOOK_META || { title: "", author: "", grupos: [], totalAll: 0 };
  var DATA = {};            // gid -> 分册数据
  var AUDIO = "audio/";
  var LS_DONE = "sv15000_done", LS_THEME = "sv15000_theme", LS_POS = "sv15000_pos";
  var LS_SRS = "sv15000_srs";
  var SRS_INT = [0, 10 * 60 * 1000, 60 * 60 * 1000, 864e5, 3 * 864e5, 7 * 864e5];
  var study = { active: false, mode: "card", scope: "sec", items: [], i: 0, total: 0,
                known: 0, unknown: 0, cur: null, dueOnly: false, srs: {} };

  var state = { g: 0, p: 0, s: 0, done: {}, theme: "light" };
  var FLAT = [];            // 全局 Parte 顺序 [{g,p,gid,no,name}]
  var el = function (id) { return document.getElementById(id); };

  /* 词性 → 中文（覆盖旧意语缩写 + 新短码规范 Nm/Nf/Agg/Va/Ve/Va·Ve + 扩展短码） */
  var POS_ZH = {
    /* 旧标签兼容 */
    "n":"名词","s":"名词","m":"阳性名词","f":"阴性名词",
    "n.m":"阳性名词","n.f":"阴性名词","s.m":"阳性名词","s.f":"阴性名词",
    "adj":"形容词","agg":"形容词",
    "v":"动词","v.t":"及物动词","v.i":"不及物动词",
    "v.tr":"及物动词","v.intr":"不及物动词","v.rifl":"反身动词","v.pr":"反身动词","i":"不及物动词",
    "avv":"副词","adv":"副词","prep":"介词","cong":"连词",
    "art":"冠词","pron":"代词","inter":"叹词","escl":"感叹词","loc":"短语","pl":"复数","inv":"不变",
    "形":"形容词","名":"名词","介":"介词","副":"副词","固":"固定搭配","短":"短语",
    /* 新短码规范 */
    "nm":"阳性名词","nf":"阴性名词","agg":"形容词",
    "va":"助动词avere","ve":"助动词essere","va/ve":"双助动词",
    "avv":"副词","prep":"介词","cong":"连词","art":"冠词","pron":"代词","inter":"叹词","loc":"短语","pl":"复数","inv":"不变",
    "n":"名词",
    /* 大小写兼容（显示层统一小写键） */
    "Nm":"阳性名词","Nf":"阴性名词","Agg":"形容词",
    "Va":"助动词avere","Ve":"助动词essere","Va/Ve":"双助动词",
    "Avv":"副词","Prep":"介词","Cong":"连词","Art":"冠词","Pron":"代词","Inter":"叹词","Loc":"短语","Pl":"复数","Inv":"不变",
    "N":"名词","Nm/Nf":"阳性/阴性名词"
  };
  function posZh(p) {
    if (!p) return "";
    function look(s) {
      if (POS_ZH[s] != null) return POS_ZH[s];
      var lc = s.toLowerCase();
      if (POS_ZH[lc] != null) return POS_ZH[lc];
      var t = s.replace(/\.+$/, ""); if (POS_ZH[t] != null) return POS_ZH[t];
      var k = t.replace(/\./g, "").toLowerCase(); if (POS_ZH[k] != null) return POS_ZH[k];
      return null;
    }
    function one(tok) {
      tok = tok.trim();
      var a = look(tok); if (a) return a;
      if (tok.indexOf(".") >= 0) {
        var mp = tok.split(".").filter(Boolean).map(look);
        if (mp.length && mp.every(function (m) { return m != null; })) return mp.join("·");
      }
      return tok;
    }
    return p.trim().split(/\s+/).map(one).join("·");
  }
  var content = el("content");

  function buildFlat() {
    FLAT = [];
    META.grupos.forEach(function (gr, gi) {
      gr.partes.forEach(function (pt, pi) {
        FLAT.push({ g: gi, p: pi, gid: pt.gid, no: pt.no, name: pt.name });
      });
    });
  }
  function curParte() { return META.grupos[state.g].partes[state.p]; }
  function curSec() { return curParte().secs[state.s]; }
  function esc(t) {
    return String(t == null ? "" : t).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  /* 去重音归一化：让无重音输入(perche)也能匹配带重音词(perché)、citta→città、piu→più */
  function foldAcc(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  /* ---------- localStorage ---------- */
  function loadLS() {
    try { state.done = JSON.parse(localStorage.getItem(LS_DONE) || "{}"); } catch (e) { state.done = {}; }
    state.theme = localStorage.getItem(LS_THEME) || "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    try {
      var pos = JSON.parse(localStorage.getItem(LS_POS) || "null");
      if (pos && META.grupos.length) {
        state.g = pos.g || 0; state.p = pos.p || 0; state.s = pos.s || 0;
        if (!META.grupos[state.g]) { state.g = 0; state.p = 0; state.s = 0; }
        else if (!META.grupos[state.g].partes[state.p]) { state.p = 0; state.s = 0; }
        else if (!curParte().secs[state.s]) state.s = 0;
      }
    } catch (e) { }
  }
  function saveDone() { try { localStorage.setItem(LS_DONE, JSON.stringify(state.done)); } catch (e) { } }
  function savePos() { try { localStorage.setItem(LS_POS, JSON.stringify({ g: state.g, p: state.p, s: state.s })); } catch (e) { } }

  /* ---------- 数据加载 ---------- */
  var LOAD_CB = {};          // 同一大类并发加载时合并回调，避免重复注入 script
  function loadParte(gid, cb) {
    if (DATA[gid]) { cb(DATA[gid]); return; }
    if (LOAD_CB[gid]) { LOAD_CB[gid].push(cb); return; }
    LOAD_CB[gid] = [cb];
    var s = document.createElement("script");
    s.src = "data/sec/" + gid + ".js";
    function fin(d) {
      var cbs = LOAD_CB[gid] || []; delete LOAD_CB[gid];
      cbs.forEach(function (f) { f(d); });
    }
    s.onload = function () {
      var d = (window.BOOK_DATA || {})[gid] || null;
      if (d) DATA[gid] = d;
      s.remove(); fin(d);
    };
    s.onerror = function () { s.remove(); fin(null); };
    document.head.appendChild(s);
  }
  /* 按需加载若干 Parte（本篇/全书共用） */
  function loadPartes(list, cb) {
    var rest = list.filter(function (pt) { return !DATA[pt.gid]; });
    if (!rest.length) { cb(); return; }
    var n = rest.length;
    rest.forEach(function (pt) { loadParte(pt.gid, function () { if (--n <= 0) cb(); }); });
  }
  function loadAll(cb) {
    var rest = FLAT.filter(function (f) { return !DATA[f.gid]; });
    if (!rest.length) { cb(); return; }
    var n = rest.length;
    rest.forEach(function (f) {
      loadParte(f.gid, function () { if (--n <= 0) cb(); });
    });
  }

  /* ---------- 目录（篇 → Parte → Sezione） ---------- */
  // 目录只在初始化时构建一次；之后切节仅做状态同步（展开 / 当前项高亮 / 已学绿点 / 计数），
  // 不再每次 render 都 innerHTML 全量重建 64KB 的整棵目录 DOM（原实现每次切节重写 ~490 个节点，明显掉帧）。
  var TOC = { built: false, gNodes: [], pNodes: [], secs: [], secMap: {}, active: null, openKey: "", countTxt: "" };

  function renderToc() {
    if (!TOC.built) buildToc();
    syncToc();
  }

  function buildToc() {
    var toc = el("toc"), h = "";
    META.grupos.forEach(function (gr, gi) {
      h += '<div class="grupo" data-g="' + gi + '">'
        + '<div class="grupo-hd" data-g="' + gi + '"><span class="caret">▶</span>'
        + '<span class="gname">' + esc(gr.name) + '</span>'
        + '<span class="gcount">' + gr.partes.length + '</span></div><div class="parte-list">';
      gr.partes.forEach(function (pt, pi) {
        h += '<div class="parte-item" data-g="' + gi + '" data-p="' + pi + '">'
          + '<div class="parte-hd" data-g="' + gi + '" data-p="' + pi + '">'
          + '<span class="caret">▶</span><span class="pno">' + pt.no + '</span>'
          + '<span class="pname">' + esc(pt.name) + '</span></div><div class="sec-list">';
        pt.secs.forEach(function (s, si) {
          h += '<div class="sec-item" data-g="' + gi
            + '" data-p="' + pi + '" data-s="' + si + '">'
            + '<span class="sno">' + s.no + '</span>'
            + '<span class="sname">' + esc(s.name) + '</span>'
            + '</div>';
        });
        h += '</div></div>';
      });
      h += '</div></div>';
    });
    toc.innerHTML = h;

    TOC.gNodes = Array.prototype.slice.call(toc.querySelectorAll(".grupo"));
    TOC.pNodes = Array.prototype.slice.call(toc.querySelectorAll(".parte-item"));
    var snodes = toc.querySelectorAll(".sec-item");
    TOC.secs = []; TOC.secMap = {};
    for (var i = 0; i < snodes.length; i++) {
      var node = snodes[i];
      var g = +node.getAttribute("data-g"), p = +node.getAttribute("data-p"), s = +node.getAttribute("data-s");
      var pt = META.grupos[g].partes[p], sm = pt.secs[s];
      var rec = { node: node, g: g, p: p, s: s, key: pt.gid + "-" + sm.no, dot: null };
      TOC.secs.push(rec);
      TOC.secMap[g + "-" + p + "-" + s] = rec;
    }
    TOC.built = true; TOC.active = null; TOC.openKey = ""; TOC.countTxt = "";
  }

  function syncToc() {
    var g = state.g, p = state.p, s = state.s, i;
    // 手风琴展开：仅当前所在篇、当前大类展开
    var ok = g + "-" + p;
    if (TOC.openKey !== ok) {
      TOC.openKey = ok;
      for (i = 0; i < TOC.gNodes.length; i++) TOC.gNodes[i].classList.toggle("open", i === g);
      for (i = 0; i < TOC.pNodes.length; i++) {
        var pn = TOC.pNodes[i];
        pn.classList.toggle("open", +pn.getAttribute("data-g") === g && +pn.getAttribute("data-p") === p);
      }
    }
    // 当前小节高亮
    var want = TOC.secMap[g + "-" + p + "-" + s] || null;
    if (TOC.active !== want) {
      if (TOC.active) TOC.active.node.classList.remove("active");
      if (want) want.node.classList.add("active");
      TOC.active = want;
    }
    // 已学绿点 + 计数
    var nd = 0;
    for (i = 0; i < TOC.secs.length; i++) {
      var e = TOC.secs[i], done = !!state.done[e.key];
      if (done) nd++;
      if (done && !e.dot) { e.dot = document.createElement("span"); e.dot.className = "sdot"; e.node.appendChild(e.dot); }
      else if (!done && e.dot) { e.node.removeChild(e.dot); e.dot = null; }
    }
    var txt = META.grupos.length + " 篇 · " + FLAT.length + " 大类 · " + TOC.secs.length
      + " 小节 · 已学 " + nd;
    if (txt !== TOC.countTxt) { TOC.countTxt = txt; el("sideCount").textContent = txt; }
  }

  /* ---------- 内容 ---------- */
  var RENDER_TOK = 0;   // 快速连续切节时丢弃迟到的旧渲染回调（旧实现里慢返回的旧小节会覆盖新小节内容）
  function render() {
    var pm = curParte(), sm = curSec();
    if (!pm || !sm) return;
    var tok = ++RENDER_TOK;
    loadParte(pm.gid, function (d) {
      if (tok !== RENDER_TOK) return;
      if (!d) { content.innerHTML = '<div class="empty">加载失败</div>'; return; }
      var sec = null;
      for (var i = 0; i < d.secs.length; i++) if (d.secs[i].no === sm.no) sec = d.secs[i];
      if (!sec) { content.innerHTML = '<div class="empty">未找到该小节</div>'; return; }

      var gr = META.grupos[state.g];
      var key = pm.gid + "-" + sm.no, isDone = !!state.done[key];
      var h = '<div class="crumb">' + esc(gr.name) + ' › Parte ' + pm.no
        + ' <b>' + esc(pm.name) + '</b> · Sezione ' + sm.no + '</div>'
        + '<h1 class="sec-title">' + esc(sm.name) + '</h1>'
        + '<div class="sec-meta"><span>终极分类词 ' + sec.w.length + '</span>'
        + '<span>经典实用句 ' + sec.s.length + '</span>'
        + '<span>词汇大拓展 ' + sec.e.length + '</span>'
        + '<button class="btn-done' + (isDone ? " on" : "") + '" id="doneBtn">'
        + (isDone ? "✓ 已学完" : "标记学完") + '</button></div>'
        + navRow();

      if (sec.w.length) h += block("终极分类词", "w", sec.w);
      if (sec.s.length) h += blockSent(sec.s);
      if (sec.e.length) h += block("词汇大拓展", "e", sec.e);
      if (!sec.w.length && !sec.s.length && !sec.e.length)
        h += '<div class="empty">本节内容待补充 —— 在 <code>data/sec/'
          + pm.gid + '.js</code> 的对应小节里填入 w（终极分类词）/ s（经典实用句）/ e（词汇大拓展）即可显示。</div>';

      // 页面底部：上一页 / 下一页
      h += navFoot();

      content.innerHTML = h;
      window.scrollTo(0, 0);
      bindContent();
      // 全盘播放时在播放范围覆盖的小节内翻页不打断（范围=全书/本篇/本大类可边听边翻）；
      // 超出范围（如范围=本节）或本来没在播则按原逻辑停止/复位
      if (!playCoversCurrent()) stopPlay();
      renderToc();
      // 预热本节音频（内部延迟 ~300ms 入队并按节取消，连续切节时不发无效请求）
      preloadSectionAudio(sec);
    });
  }

  // 计算上/下一「页」(小节) 的目标位置；到边界返回 null（不改变 state）
  function navTarget(dir) {
    if (dir === "prev") {
      if (state.s > 0) return { g: state.g, p: state.p, s: state.s - 1 };
      var fi = flatIndex();
      if (fi <= 0) return null;
      var pv = FLAT[fi - 1];
      return { g: pv.g, p: pv.p, s: META.grupos[pv.g].partes[pv.p].secs.length - 1 };
    }
    if (state.s < curParte().secs.length - 1) return { g: state.g, p: state.p, s: state.s + 1 };
    var fi2 = flatIndex();
    if (fi2 >= FLAT.length - 1) return null;
    var nx = FLAT[fi2 + 1];
    return { g: nx.g, p: nx.p, s: 0 };
  }
  // 目标位置的小节信息（含用于显示的标题）
  function navTargetInfo(dir) {
    var t = navTarget(dir);
    if (!t) return null;
    var gr = META.grupos[t.g];
    if (!gr) return null;
    var pt = gr.partes[t.p];
    if (!pt) return null;
    var sc = pt.secs[t.s];
    if (!sc) return null;
    var sameParte = (t.g === state.g && t.p === state.p);
    return { name: sameParte ? sc.name : (pt.name + " · " + sc.name) };
  }

  function navRow() {
    var pv = navTarget("prev"), nx = navTarget("next");
    var prev = pv ? '<button data-nav="prev">← 上一节</button>' : '<button disabled>← 上一节</button>';
    var next = nx ? '<button data-nav="next">下一节 →</button>' : '<button disabled>下一节 →</button>';
    return '<div class="nav-row">' + prev + next + '</div>';
  }

  // 页面底部的「上一页 / 下一页」，并显示将要跳转的小节标题
  function navFoot() {
    var pv = navTargetInfo("prev"), nx = navTargetInfo("next");
    var h = '<div class="nav-foot">';
    if (pv) {
      h += '<button class="nf-btn nf-prev" data-nav="prev" title="上一页：' + esc(pv.name) + '">'
        + '<span class="nf-dir">← 上一页</span>'
        + '<span class="nf-name">' + esc(pv.name) + '</span></button>';
    } else {
      h += '<button class="nf-btn nf-prev" disabled><span class="nf-dir">← 上一页</span>'
        + '<span class="nf-name">已达最前一节</span></button>';
    }
    if (nx) {
      h += '<button class="nf-btn nf-next" data-nav="next" title="下一页：' + esc(nx.name) + '">'
        + '<span class="nf-dir">下一页 →</span>'
        + '<span class="nf-name">' + esc(nx.name) + '</span></button>';
    } else {
      h += '<button class="nf-btn nf-next" disabled><span class="nf-dir">下一页 →</span>'
        + '<span class="nf-name">已达最后一节</span></button>';
    }
    return h + '</div>';
  }
  function flatIndex() {
    for (var i = 0; i < FLAT.length; i++)
      if (FLAT[i].g === state.g && FLAT[i].p === state.p) return i;
    return 0;
  }

  function block(title, kind, arr) {
    var gid = curParte().gid, sno = curSec().no;
    var h = '<div class="block"><div class="block-hd"><h3>' + title + '</h3>'
      + '<span class="tag">' + arr.length + '</span>'
      + '<button class="mini-play" data-playblock="' + kind + '">▶ 连播本组</button></div>';
    arr.forEach(function (it, i) {
      var id = uid(gid, sno, kind, i);
      h += '<div class="row" id="' + id + '"><span class="idx">' + (i + 1) + '</span>'
        + '<div class="body"><div class="line-es">'
        + '<span class="es" data-a="' + AUDIO + it[3] + '">' + esc(it[1]) + '</span>'
        // 阴阳合写词条：显示阴性形态，点击单独发音
        + (it[7] ? '<span class="fem-pill" data-a="' + AUDIO + it[7] + '" title="阴性形态单独发音">♀ '
            + esc(it[8] || "") + '</span>' : '')
        // 意语词性标注置于意大利语单词后方
        + (it[2] ? ' <span class="pos">' + esc(it[2]) + '</span>' : '')
        + '</div>'
        // 意语音标置于单词下方
        + (it[6] ? '<div class="ipa-line pron" title="意语音标">/' + esc(it[6]) + '/</div>' : '')
        + '<div class="zh" data-a="' + AUDIO + it[4] + '">' + esc(it[0])
        + (it[2] ? ' <span class="pos pos-zh">' + esc(posZh(it[2])) + '</span>' : '')
        + '</div>'
        + (it[5] ? '<div class="py pron">' + esc(it[5]) + '</div>' : '')
        + '</div>'
        // 有阴性形态时 🔊 连播「阳性 → 阴性」
        + '<button class="spk" data-a="' + AUDIO + it[3] + '"'
        + (it[7] ? ' data-a2="' + AUDIO + it[7] + '" title="意语发音（阳性→阴性）"' : ' title="意语发音"')
        + '>🔊</button>'
        + '<button class="spk" data-a="' + AUDIO + it[4] + '" title="中文发音">汉</button></div>';
    });
    return h + '</div>';
  }

  function blockSent(arr) {
    var gid = curParte().gid, sno = curSec().no, kind = "s";
    var h = '<div class="block"><div class="block-hd"><h3>经典实用句</h3>'
      + '<span class="tag">' + arr.length + '</span>'
      + '<button class="mini-play" data-playblock="' + kind + '">▶ 连播本组</button></div>';
    arr.forEach(function (it, i) {
      var id = uid(gid, sno, kind, i);
      h += '<div class="sent" id="' + id + '">'
        + '<div class="s-es" data-a="' + AUDIO + it[3] + '">' + esc(it[0]) + '</div>'
        + (it[6] ? '<div class="s-ipa pron">/' + esc(it[6]) + '/</div>' : '')
        + '<div class="s-zh" data-a="' + AUDIO + it[4] + '">' + esc(it[1]) + '</div>'
        + (it[5] ? '<div class="s-py pron">' + esc(it[5]) + '</div>' : '')
        + (it[2] ? '<div class="s-src">' + esc(it[2]) + '</div>' : '') + '</div>';
    });
    return h + '</div>';
  }

  function uid(gid, sno, kind, i) { return "u" + gid + "_" + sno + "_" + kind + "_" + i; }

  function bindContent() {
    var db = el("doneBtn");
    if (db) db.onclick = function () {
      var k = curParte().gid + "-" + curSec().no;
      if (state.done[k]) delete state.done[k]; else state.done[k] = 1;
      saveDone();
      // 只就地更新按钮与目录绿点/计数，不整页重渲染（旧实现会打断正在播放的音频并把页面滚回顶部）
      var on = !!state.done[k];
      db.classList.toggle("on", on);
      db.textContent = on ? "✓ 已学完" : "标记学完";
      renderToc();
    };
    content.querySelectorAll("[data-nav]").forEach(function (b) {
      b.onclick = function () { navigate(b.getAttribute("data-nav")); };
    });
    content.querySelectorAll(".mini-play").forEach(function (b) {
      b.onclick = function () {
        var kind = b.getAttribute("data-playblock");
        unlockAudio();
        var cover = scopeCover();
        buildUnits("sec", function () {
          P.units = P.units.filter(function (u) { return u.kind === kind; });
          P.dirty = false; P.cover = cover; expand(); doStart();
        });
      };
    });
  }

  function navigate(dir) {
    var t = navTarget(dir);
    if (!t) return;
    state.g = t.g; state.p = t.p; state.s = t.s;
    savePos(); render();
  }

  /* ================= 播放引擎 ================= */
  function mkPlayer() {
    var a = new Audio();
    try {
      a.preload = "auto";
      // 部分国产浏览器（荣耀/华为/OPPO 等）需 playsinline 才允许非全屏/锁屏继续播放
      a.setAttribute("playsinline", "");
      a.setAttribute("webkit-playsinline", "");
    } catch (e) { }
    return a;
  }
  // 极短静音 wav（0.1s）：在用户点击播放的同一手势里先 play() 一次，解锁浏览器自动播放限制
  var SILENT_SRC = "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";

  var P = {
    units: [], list: [], i: 0, playing: false, dirty: true,
    audio: mkPlayer(),          // 单一常驻播放器：整条播放列表始终复用同一个 media 元素
    timer: null, seq: 0, err: 0,
    blocked: false,             // play() 被浏览器拦截（息屏/后台策略），待回前台或交互后重试
    retryTimer: null, retryN: 0,
    unlocked: false
  };

  /* ---------- 息屏 / 后台播放（荣耀 MagicOS、华为 HarmonyOS、OPPO ColorOS 等） ----------
     国产系统浏览器在息屏/切后台后会限制页面：
       1) 冻结 setTimeout 定时器（条目间隔定时器不走 → 播一条就停）；
       2) 只允许息屏前正在发声的那个 media 元素继续出声，其他 <audio> 元素 play() 被拒绝或挂起。
     旧实现用「双播放器交替 + 每条切换元素」：一旦其中一个元素在后台失效，play() 被拒后旧代码
     直接 advance() 跳过该条 → 每隔一条被跳过，表现为「只报中文 / 只报意大利语」；连续失败后
     列表被快速跑完 → 「播不了几个词就停」。此外系统抢占音频焦点触发的 pause 事件没人处理，
     也会让播放停住。
     现在的做法：
       A) 整个列表只用同一个常驻 <audio> 元素，熄屏前在播的元素就是之后一直出声的元素；
       B) play() 失败区分原因：NotAllowedError/挂起 → 不跳过，标记 blocked 后延迟重试 + 回前台重试；
          AbortError（自己切歌打断）直接忽略；只有真正的媒体错误才跳下一条，且连续错误封顶；
       C) 监听系统/外部的 pause（非本页主动暂停）→ 自动 resume，配合 Media Session 播控；
       D) 页面不可见时跳过条目间隔，ended 回调里同步切下一条；Media Session 元数据/状态持续更新；
       E) 看门狗定时巡检：被暂停就恢复、卡在结尾就推进、缓冲挂死就重载当前条。 */
  var MS = (typeof navigator !== "undefined" && navigator.mediaSession) || null;

  function msSet(action, fn) {
    if (!MS || !MS.setActionHandler) return;
    try { MS.setActionHandler(action, fn); } catch (e) { }
  }
  function msState(st) {
    if (!MS) return;
    try { MS.playbackState = st; } catch (e) { }
  }
  function pageHidden() {
    try { return !!document.hidden || document.visibilityState === "hidden"; } catch (e) { return false; }
  }
  function unitNames(uidStr) {
    var m = /^u(\d+)_(\d+)_/.exec(uidStr || ""), out = { parte: "", sec: "" };
    if (!m) return out;
    var gid = parseInt(m[1], 10), sno = parseInt(m[2], 10);
    for (var gi = 0; gi < META.grupos.length; gi++) {
      var ps = META.grupos[gi].partes;
      for (var pi = 0; pi < ps.length; pi++) if (ps[pi].gid === gid) {
        out.parte = ps[pi].name || "";
        var ss = ps[pi].secs || [];
        for (var si = 0; si < ss.length; si++) if (ss[si].no === sno) { out.sec = ss[si].name || ""; break; }
        return out;
      }
    }
    return out;
  }
  function updateMediaMeta(it) {
    if (!MS || typeof MediaMetadata === "undefined" || !it) return;
    try {
      var nm = unitNames(it.uid);
      var zh = it.zh || "", es = it.es || "";
      var title, artist;
      if (it.lang === "zh") { title = zh || es; artist = es ? (es + " · 中文") : "中文"; }
      else { title = es || zh; artist = zh ? (zh + " · 意大利语") : "意大利语"; }
      MS.metadata = new MediaMetadata({
        title: title || "意大利语单词随身背",
        artist: artist || "意大利语单词随身背",
        album: (nm.parte ? nm.parte + " · " : "") + (nm.sec || "意语单词随身背")
      });
    } catch (e) { }
  }
  function setupMediaSession() {
    if (!MS) return;
    msSet("play", function () {
      if (!P.playing) startPlay();
      else { P.retryN = 0; P.blocked = false; resumeNow(); }
    });
    msSet("pause", function () { if (P.playing) pausePlay(); });
    msSet("stop", function () { stopPlay(false); });
    msSet("previoustrack", function () { jumpUnit(-1); });
    msSet("nexttrack", function () { jumpUnit(1); });
  }

  /* ---------- 播放恢复 / 错误处理 ---------- */
  // 在用户手势里用静音短音频解锁音频元素（应对严格的自动播放策略）
  function unlockAudio() {
    if (P.unlocked) return;
    P.unlocked = true;
    try {
      var a = P.audio;
      a.muted = true;
      a.src = SILENT_SRC;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () { });
    } catch (e) { }
  }
  function clearRetry() {
    clearTimeout(P.retryTimer); P.retryTimer = null;
  }
  // play() 被拦截/挂起时按退避间隔重试（不跳过当前条目）
  function scheduleResume() {
    if (!P.playing || P.retryTimer) return;
    if (P.retryN >= 10) return;      // 次数封顶，等 visibilitychange/focus/Media Session 再唤醒
    var delay = Math.min(4000, 300 * Math.pow(1.6, P.retryN));
    P.retryN++;
    P.retryTimer = setTimeout(function () {
      P.retryTimer = null;
      if (!P.playing || P.timer) return;
      var a = P.audio;
      if (!a.paused && !a.ended) return;
      resumeNow();
    }, delay);
  }
  // 在当前条目上重新 play（系统暂停后恢复 / 拦截后重试）
  function resumeNow() {
    if (!P.playing) return;
    // 连续流模式：音频元素本身就是整条流，只需继续播放（已缓冲数据不依赖 JS 切条）
    if (STR.on && STR.list === P.list) {
      var sa = P.audio;
      if (sa.ended) { if (!P.blocked) streamEnded(); return; }   // 播到 Blob 末尾：按循环/下一段/结束处理，不从头重播
      if (!sa.paused) return;
      streamPlay();
      return;
    }
    var a = P.audio, it = P.list[P.i];
    if (!it || a._key !== it.src) { step(); return; }
    if (!a.paused) return;                   // 已经在播
    if (a.ended) { advance(); return; }
    var seq = P.seq;
    P.blocked = false;
    try { a.muted = false; a.playbackRate = rate(); } catch (e) { }
    var pr = null;
    try { pr = a.play(); } catch (e) { pr = null; }
    if (pr && pr.then) {
      pr.then(function () {
        if (seq !== P.seq || !P.playing) return;
        P.blocked = false; P.err = 0; P.retryN = 0;
        msState("playing");
      }, function (err) {
        if (seq !== P.seq || !P.playing) return;
        var nm = (err && err.name) || "";
        if (nm === "AbortError") return;
        if (nm === "NotAllowedError") {
          P.blocked = true; msState("paused"); scheduleResume();
          return;
        }
        P.err++;
        if (P.err > 8) { failStop(); return; }
        advance();
      });
    }
  }
  // step() 里 play() 被拒绝时的统一处理
  function onPlayReject(seq, err) {
    if (seq !== P.seq || !P.playing) return;
    var nm = (err && err.name) || "";
    // 自己切歌/暂停导致的 AbortError 属正常，忽略（旧代码当成失败跳过条目）
    if (nm === "AbortError") return;
    if (nm === "NotAllowedError") {
      P.blocked = true; msState("paused"); scheduleResume();
      return;
    }
    P.err++;
    if (P.err > 8) { failStop(); return; }
    advance();
  }
  function failStop() {
    pausePlay();
    if (STR.on) streamDestroy();
    el("plLabel").textContent = "播放出错，请检查网络后重试";
  }
  // 常驻播放器事件（只绑定一次）
  function bindEngine() {
    var a = P.audio;
    a.addEventListener("ended", function () {
      if (STR.on && STR.list === P.list) {
        if (STR.swapping) return;
        if (P.playing && !P.blocked) streamEnded();
        return;
      }
      if (!P.playing || P.blocked) return;
      var it = P.list[P.i];
      if (!it || a._key !== it.src) return;
      advance();
    });
    a.addEventListener("error", function () {
      if (STR.on && STR.list === P.list) {
        if (P.playing) streamFallback("audio_error");     // 流媒体出错 → 退回逐条引擎
        return;
      }
      if (!P.playing || P.blocked) return;
      var it = P.list[P.i];
      if (!it || a._key !== it.src) return;
      P.err++;
      if (P.err > 8) { failStop(); return; }
      advance();
    });
    a.addEventListener("pause", function () {
      if (!P.playing || P.blocked) return;
      if (STR.swapping) return;              // 连续流换源瞬间的暂停属正常，不当作外部暂停
      if (!a.paused) return;                 // 程序内 pause 后马上又 play() 了
      if (P.timer) return;                   // 条目间隔期间的正常暂停
      if (a.ended) return;
      if (!STR.on && a._key !== (P.list[P.i] && P.list[P.i].src)) return;  // 旧音频残留事件
      // 外部暂停（系统抢焦点/息屏被浏览器暂停/通知栏暂停）→ 自动尝试恢复
      scheduleResume();
    });
    a.addEventListener("playing", function () {
      P.err = 0; P.retryN = 0; P.blocked = false; clearRetry();
      if (STR.on && STR.swapping) STR.swapping = false;   // 新流已实际出声：换源完成，不再压制 pause/ended
      if (P.playing) { msState("playing"); if (STR.on) streamPump(); }
    });
    // 连续流：时间推进 → 同步当前条目（高亮/进度/锁屏信息）并继续补充缓冲
    a.addEventListener("timeupdate", function () {
      if (!STR.on || STR.list !== P.list || !P.playing) return;
      var gi = streamTimeToIndex(a.currentTime);
      if (gi != null && gi !== P.i && P.list[gi]) {
        P.i = gi;
        var it = P.list[gi];
        highlight(it.uid); updateProgress(); updateMediaMeta(it);
      }
      streamPump();
    });
  }
  // 看门狗：被外部挂起/事件丢失时兜底
  var WD_STALL = 0;
  function watchdog() {
    if (!P.playing) { WD_STALL = 0; return; }
    if (STR.on && STR.list === P.list) {
      var sa = P.audio;
      if (!STR.started) {
        // 还没拼出首个连续流：若长时间也没有任何抓取在途（资源都取不到）才退回逐条引擎
        if (STR.born && Date.now() - STR.born > 12000 && !STR.fetching && !STR.startTimer) streamFallback("start_timeout");
        return;
      }
      if (STR.swapping) {
        // 换源续播中，不误判；但 loadedmetadata/定时器都失效时不能无限挂起
        if (STR.swapAt && Date.now() - STR.swapAt > 5000) {
          STR.swapping = false;
          if (P.playing && sa.paused && !sa.ended) streamPlay();
        }
        return;
      }
      if (sa.ended) { if (!P.blocked) streamEnded(); return; }
      if (sa.paused) { if (!P.blocked) scheduleResume(); return; }
      if (!pageHidden() && sa.readyState < 3) {
        // 已有音频却长时间读不出（WebView 把媒体管线挂起/耗尽）→ 从当前条目重建连续流
        WD_STALL++;
        if (WD_STALL >= 5) { WD_STALL = 0; startStream(P.i); }
      } else WD_STALL = 0;
      streamPump();
      return;
    }
    if (P.timer) return;
    var a = P.audio, it = P.list[P.i];
    if (!it || a._key !== it.src) {
      // 列表被重建/错位而播放器没同步（如改播放顺序、改范围）：主动对齐到当前条目，避免静默卡死
      WD_STALL = 0;
      if (P.list.length) step(); else stopPlay(true);
      return;
    }
    if (a.ended) { advance(); return; }
    if (a.paused) {
      if (!P.blocked) scheduleResume();
      return;
    }
    // 已在播放态但长时间缓冲不出来（后台网络被挂起）→ 重载当前条目
    if (a.readyState < 3) {
      WD_STALL++;
      if (WD_STALL >= 8) { WD_STALL = 0; step(); }
    } else WD_STALL = 0;
  }

  /* ================= 连续流播放引擎（整段 MP3 Blob） =================
     逐条切换 <audio src> 在息屏/后台有两个死穴：部分国产浏览器会冻结页面 JS（ended 回调不执行，
     下一条永远不播），或在后台拒绝换源后的 play()。二者都表现为「播几条就停」。
     这里把整份播放列表的 mp3 帧按顺序拼成一个连续的 mp3 Blob 交给同一个 <audio> 播放：
     条目之间不需要 JS 参与，即使息屏后 JS 被冻结，已拼进 Blob 的内容也会一直播下去；
     高亮/进度/锁屏信息通过 timeupdate 按时间轴反查条目，只影响界面不影响出声。
     相比 MediaSource：不依赖各 WebView 对 audio/mpeg MSE 的支持（X5/WKWebView 未必支持），
     也不受 Chromium MSE 音频缓冲配额（约 2~12MB，低内存机型更小）限制——Blob 就是普通媒体资源；
     已抓回的音频按「连续就绪前缀」分批并入 Blob，播放中原地换源并保持播放位置。
     单个 Blob 达到上限（条数/字节）后，播到结尾自动从下一段重建继续。
     Blob 不可用或出错的浏览器自动退回原来的逐条播放引擎（stepOld）。 */
  var STREAM_OK = !!(window.Blob && window.URL && URL.createObjectURL && window.Audio);
  var FORCE_OLD = /[?&]old=1\b/.test(location.search || "");   // 调试用：?old=1 强制逐条引擎
  var STREAM_AHEAD = 1800;                    // 前台预取时长目标（秒）
  var STREAM_AHEAD_HIDDEN = 5400;             // 切后台/息屏瞬间加大预取目标
  var STREAM_FETCH_MAX = 16;                  // 并行抓取条数：高延迟网络下并发越高，息屏前拼进 Blob 的内容越多
  var STREAM_MAX_ITEMS = parseInt((/[?&]streammax=(\d+)/.exec(location.search || "") || [])[1], 10) || 1200;   // 单个连续流最多包含的条目数（约 50 分钟音频；?streammax=N 仅供测试）
  var STREAM_MAX_BYTES = 24 * 1024 * 1024;    // 单个连续流字节上限
  var STREAM_INIT_ITEMS = 5;                  // 攒够多少条就绪音频即起播（不等全量抓完）
  var STR = {
    on: false, fallback: false, gen: 0, url: null, blob: null,
    list: null, k0: 0, n: 0, t0: [], t1: [], durEst: [],
    cur: 0, cursor: 0, fetchNext: 0, fetching: 0, bufs: {},
    op: "", opAt: 0, opLen: 0, opEnd: 0,
    ended: false, bytesAppended: 0, removedTo: 0, errConsec: 0,
    aheadTarget: 0, born: 0, gapCache: {}, why: "",
    started: false, swapping: false, swapTok: 0, swapAt: 0, startTimer: 0,
    chunkFull: false, nextExt: 8, blobBytes: 0
  };
  // 0.1 秒静音 MP3（24kHz / 48kbps / 单声道，7 帧 = 0.168s，纯 MP3 帧无 ID3），
  // 用于在连续流里还原「条目间隔」：追加若干遍静音帧即可在时间轴上留出停顿
  var SILENCE_B64 = "//NkxAAAAANIAAAAAExBTUVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV";
  var SILENCE_U8 = null;
  function silenceBytes() {
    if (!SILENCE_U8) {
      try {
        var bin = atob(SILENCE_B64), u = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        SILENCE_U8 = u;
      } catch (e) { SILENCE_U8 = new Uint8Array(0); }
    }
    return SILENCE_U8;
  }
  function gapBytes(rep) {
    var key = String(rep);
    if (STR.gapCache[key]) return STR.gapCache[key];
    var sil = silenceBytes(), one = sil.length;
    if (!one) return null;
    var out = new Uint8Array(one * rep);
    for (var i = 0; i < rep; i++) out.set(sil, i * one);
    STR.gapCache[key] = out;
    return out;
  }
  // 去掉 ID3v2 头 / ID3v1 尾，只留纯 MP3 帧（MSE 的 mp3 解析器要求帧流连续）
  function cleanMp3(u) {
    var s = 0, e = u.length;
    if (e - s > 10 && u[s] === 0x49 && u[s + 1] === 0x44 && u[s + 2] === 0x33) {
      var sz = ((u[s + 6] & 0x7f) << 21) | ((u[s + 7] & 0x7f) << 14) | ((u[s + 8] & 0x7f) << 7) | (u[s + 9] & 0x7f);
      s += 10 + sz + ((u[s + 5] & 0x10) ? 10 : 0);
    }
    if (e - s > 128 && u[e - 128] === 0x54 && u[e - 127] === 0x41 && u[e - 126] === 0x47) e -= 128;
    if (s === 0 && e === u.length) return u;
    if (s >= e) return new Uint8Array(0);
    return u.subarray(s, e);
  }
  // 逐帧扫描 MP3 头统计精确时长（秒）：24kHz/48kbps 下每帧 576 采样 = 24ms
  function mp3Duration(u) {
    var BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
    var BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    var SR1 = [44100, 48000, 32000], SR2 = [22050, 24000, 16000], SR25 = [11025, 12000, 8000];
    var i = 0, n = u.length, samples = 0, rate = 24000, frames = 0, guard = 0;
    while (i + 4 <= n && guard++ < 20000) {
      if (u[i] !== 0xFF || (u[i + 1] & 0xE0) !== 0xE0) { i++; continue; }
      var ver = (u[i + 1] >> 3) & 3, layer = (u[i + 1] >> 1) & 3;
      if (ver === 1 || layer !== 1) { i++; continue; }
      var b2 = u[i + 2], bri = (b2 >> 4) & 15, sri = (b2 >> 2) & 3, pad = (b2 >> 1) & 1;
      if (bri === 0 || bri === 15 || sri === 3) { i++; continue; }
      var sr = ver === 3 ? SR1[sri] : (ver === 2 ? SR2[sri] : SR25[sri]);
      var br = ver === 3 ? BR1[bri] : BR2[bri];
      var spf = ver === 3 ? 1152 : 576;
      var fl = Math.floor((ver === 3 ? 144 : 72) * br * 1000 / sr) + pad;
      if (fl < 24 || i + fl > n) break;
      samples += spf; rate = sr; frames++;
      i += fl;
    }
    if (!frames) return 0;
    return samples / rate;
  }

  function streamDestroy() {
    STR.gen++;
    clearTimeout(STR.startTimer); STR.startTimer = 0;
    var url = STR.url;
    STR.on = false; STR.url = null; STR.blob = null;
    STR.list = null; STR.k0 = 0; STR.n = 0;
    STR.t0 = []; STR.t1 = []; STR.durEst = [];
    STR.cur = 0; STR.cursor = 0; STR.fetchNext = 0; STR.fetching = 0;
    STR.bufs = {}; STR.op = ""; STR.opAt = 0; STR.opLen = 0; STR.opEnd = 0; STR.ended = false;
    STR.bytesAppended = 0; STR.removedTo = 0; STR.errConsec = 0; STR.aheadTarget = 0; STR.born = 0;
    STR.started = false; STR.swapping = false; STR.swapAt = 0; STR.chunkFull = false; STR.swapTok++;
    STR.blobBytes = 0; STR.nextExt = 8; STR.why = "";
    if (P.audio._key === "__stream__") P.audio._key = "";
    if (url) { setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { } }, 15000); }
  }

  function streamFetch(j, gen) {
    STR.fetching++;
    var item = STR.list && STR.list[STR.k0 + j];
    if (!item) {
      STR.fetching--;
      STR.bufs[j] = new Uint8Array(0); STR.durEst[j] = 0;
      streamPump();
      return;
    }
    var src = item.src, tries = 0;
    function finish(bytes, ok) {
      if (gen !== STR.gen) return;
      STR.fetching--;
      if (ok) {
        STR.bufs[j] = bytes;
        STR.durEst[j] = mp3Duration(bytes);
      } else {
        STR.bufs[j] = new Uint8Array(0); STR.durEst[j] = 0;
        STR.errConsec++;
        if (STR.errConsec >= 12) { streamFallback("fetch_fail"); return; }
      }
      streamPump();
    }
    function load() {
      if (gen !== STR.gen) return;
      var hit = ACACHE[src], p;
      if (hit && hit.blob) p = hit.blob.arrayBuffer();
      // 与预热队列共用同一次网络请求：命中在途请求直接复用，不重复下载
      else p = fetchBlob(src).then(function (b) { return b.arrayBuffer(); });
      p.then(function (ab) {
        if (gen !== STR.gen) return;
        var c = cleanMp3(new Uint8Array(ab));
        if (c.length < 24) throw new Error("bad mp3");
        STR.errConsec = 0;
        finish(c, true);
      }).catch(function () {
        if (gen !== STR.gen) return;
        if (++tries < 3) { setTimeout(load, 250 * tries); return; }
        finish(null, false);
      });
    }
    load();
  }

  function streamPump() {
    if (!STR.on || !P.playing) return;
    var gen = STR.gen, a = P.audio;
    var target = STR.aheadTarget || STREAM_AHEAD;
    var curT = a.currentTime || 0;
    var aheadT = Math.max(0, STR.cursor - curT);
    var j;
    for (j = STR.cur; j < STR.fetchNext; j++) aheadT += STR.durEst[j] || 0.6;
    while (!STR.chunkFull && STR.fetching < STREAM_FETCH_MAX && STR.fetchNext < STR.n &&
           STR.fetchNext < STREAM_MAX_ITEMS && aheadT < target) {
      var k = STR.fetchNext++;
      aheadT += 0.6;
      streamFetch(k, gen);
    }
    streamExtend();
  }

  // 把已抓回的「连续就绪前缀」拼进 Blob：首次攒够 STREAM_INIT_ITEMS 条即起播，
  // 之后按翻倍的阈值把新到的音频并入同一个连续流（原地换源并保持播放位置）
  function streamExtend() {
    if (!STR.on) return;
    var ready = 0;
    while (STR.cur + ready < STR.n && STR.bufs[STR.cur + ready] !== undefined) ready++;
    if (!STR.started) {
      if (!ready) return;
      var allDone = STR.fetching === 0 && (STR.fetchNext >= STR.n || STR.fetchNext >= STREAM_MAX_ITEMS);
      if (ready < STREAM_INIT_ITEMS && !(allDone && ready >= 1)) return;
      if (pageHidden()) {
        // 后台/息屏后定时器会被系统冻结：就绪即同步拼出首个 Blob 起播，不等 60ms 节拍
        clearTimeout(STR.startTimer); STR.startTimer = 0;
        streamBuild(true);
        return;
      }
      if (!STR.startTimer) {
        // 稍等一个节拍，把同一轮返回的缓存音频一起并入首个 Blob（减少起播阶段换源）
        STR.startTimer = setTimeout(function () {
          STR.startTimer = 0;
          if (STR.on && !STR.started) streamBuild(true);
        }, 60);
      }
      return;
    }
    if (STR.chunkFull || !ready || STR.swapping || pageHidden()) return;
    var a = P.audio;
    var rem = STR.cursor - (a.currentTime || 0);
    // 门槛：新就绪条目达到翻倍阈值 / 剩余不足 30 秒 / 已无抓取在途（拿到的都应立即并入）
    if (ready >= STR.nextExt || rem < 30 || STR.fetching === 0) streamBuild(false);
  }

  function streamBuild(first) {
    if (!STR.on) return false;
    if (!first && STR.swapping) return false;
    var n = STR.n, j = STR.cur;
    var g = gapMs(), rep = g > 0 ? Math.max(1, Math.round(g / 168)) : 0;
    var gap = rep ? gapBytes(rep) : null;
    var gapDur = gap ? rep * 0.168 : 0;
    var t = STR.cursor, parts = [], idxs = [], bytes = 0;
    while (j < n && j < STREAM_MAX_ITEMS) {
      var b = STR.bufs[j];
      if (b === undefined) break;
      var dur = STR.durEst[j] || 0;
      var has = !!(b && b.length && dur > 0);
      var useGap = has && !!gap && j < n - 1;
      var add = has ? b.length + (useGap ? gap.length : 0) : 0;
      if (add && STR.blobBytes + bytes + add > STREAM_MAX_BYTES && j > STR.cur) break;
      idxs.push(j);
      if (has) {
        parts.push(b); bytes += b.length;
        STR.t0[j] = t; t += dur; STR.t1[j] = t;
        if (useGap) { parts.push(gap); bytes += gap.length; t += gapDur; }
      } else {
        STR.t0[j] = t; STR.t1[j] = t;
      }
      j++;
    }
    if (j === STR.cur) {
      // 已到条目/字节上限，或没有可拼的字节
      if (STR.started && STR.cur < n) STR.chunkFull = true;
      return false;
    }
    for (var q = 0; q < idxs.length; q++) delete STR.bufs[idxs[q]];
    STR.cur = j; STR.cursor = t; STR.blobBytes += bytes;
    if (j >= STREAM_MAX_ITEMS && j < n) STR.chunkFull = true;
    if (!parts.length) {
      // 这一批全是抓不到的条目（按 0 时长跳过，不占时间轴）：继续往后拼
      streamExtend();
      return false;
    }
    var blob;
    try {
      blob = first ? new Blob(parts, { type: "audio/mpeg" })
                   : new Blob([STR.blob].concat(parts), { type: "audio/mpeg" });
    } catch (e) { streamFallback("blob:" + e); return false; }
    var oldUrl = STR.url, url;
    try { url = URL.createObjectURL(blob); } catch (e) { streamFallback("bloburl:" + e); return false; }
    STR.blob = blob; STR.url = url;
    if (oldUrl && oldUrl !== url) {
      setTimeout(function () { try { URL.revokeObjectURL(oldUrl); } catch (e) { } }, 15000);
    }
    if (first) {
      STR.started = true;
      streamAttach(url, true);
      if (P.playing) {
        var it = P.list[STR.k0];
        if (it) { highlight(it.uid); updateMediaMeta(it); }
        updateProgress(); msState("playing");
      }
    } else {
      streamAttach(url, false);
    }
    STR.nextExt = Math.min(512, STR.nextExt * 2);
    return true;
  }

  // 把连续流 Blob 挂到常驻 <audio> 上：换源后恢复原播放位置并继续播；换源期间的 pause/ended 事件忽略。
  // 不把「起播/恢复位置」押在 loadedmetadata 上：部分 WebView 在后台/息屏时不派发该事件、定时器也被冻结，
  // 所以设完 src 同步写 currentTime（规范里 readyState=0 时写入的是“默认起播位置”）并立即 play()；
  // loadedmetadata 到达后只做位置校正与解除 swapping 标记。
  function streamAttach(url, first) {
    var a = P.audio, gen = STR.gen, tok = ++STR.swapTok;
    var ct = first ? 0 : (a.currentTime || 0);
    STR.swapping = true; STR.swapAt = Date.now();
    P.seq++;
    try { a._key = "__stream__"; a.src = url; } catch (e) { STR.swapping = false; streamFallback("src:" + e); return; }
    if (!first && ct > 0) { try { a.currentTime = ct; } catch (e) { } }
    if (P.playing) streamPlay();
    var done = false;
    function apply() {
      if (done) return; done = true;
      if (gen !== STR.gen || tok !== STR.swapTok) return;
      if (!first) {
        // 已经在播就只在位置明显偏离时校正，避免把正常推进的播放拉回去
        var d = (a.currentTime || 0) - ct;
        var bad = a.paused ? Math.abs(d) > 0.35 : (d < -0.5 || d > 3);
        if (bad) { try { a.currentTime = ct; } catch (e) { } }
      }
      STR.swapping = false;
      if (P.playing) streamPlay();
    }
    a.addEventListener("loadedmetadata", apply, { once: true });
    // 兜底：个别 WebView 换源后不派发 loadedmetadata —— 短超时后放行，避免 swapping 标记长期挂起
    setTimeout(function () {
      if (done || gen !== STR.gen || tok !== STR.swapTok) return;
      if (first || a.readyState >= 1 || !a.paused) apply();
      else { done = true; STR.swapping = false; if (P.playing) streamPlay(); }
    }, 800);
  }

  function streamTimeToIndex(t) {
    if (!STR.on) return null;
    var hi = Math.min(STR.cur, STR.n) - 1, lo = 0, best = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (STR.t0[mid] <= t + 0.02) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (best < 0) return null;
    return STR.k0 + best;
  }

  function streamPlay() {
    if (!P.playing) return;
    var a = P.audio;
    if (!a.paused && !a.ended) return;
    P.blocked = false;
    try { a.muted = false; a.playbackRate = rate(); } catch (e) { }
    var seq = P.seq, pr = null;
    try { pr = a.play(); } catch (e) { pr = null; }
    if (pr && pr.then) {
      pr.then(function () {
        if (seq !== P.seq || !P.playing) return;
        P.blocked = false; P.err = 0; P.retryN = 0;
        msState("playing");
      }, function (err) {
        if (seq !== P.seq || !P.playing) return;
        var nm = (err && err.name) || "";
        if (nm === "AbortError") return;
        if (nm === "NotAllowedError") { P.blocked = true; msState("paused"); scheduleResume(); return; }
        P.err++;
        if (P.err > 8) { failStop(); return; }
        streamFallback("play:" + nm + ":" + ((err && err.message) || ""));
      });
    }
  }

  function streamFallback(why) {
    var was = STR.on;
    STR.fallback = true;
    STR.why = String(why || "");
    if (was) streamDestroy();
    P.blocked = false; P.err = 0; P.retryN = 0; clearRetry();
    if (P.playing) stepOld(); else updateProgress();
  }

  // 只有「目标条目就是当前正在播/暂停的条目」时才直接复用现有音频位置；
  // 其余（上一条/下一条/进度条跳转/换顺序）一律从目标条目重建连续流，保证精确从该条开头播
  function streamPlayIndex(gi) {
    if (!STR.on || STR.list !== P.list || STR.swapping) return false;
    var j = gi - STR.k0;
    if (j < 0 || j >= STR.cur) return false;
    var a = P.audio, it = P.list[gi];
    if (!it) return false;
    var cj = streamTimeToIndex(a.currentTime || 0);
    if (cj !== gi) return false;
    clearTimeout(P.timer); P.timer = null;
    clearRetry(); P.blocked = false; P.err = 0; P.retryN = 0;
    try { a.muted = false; a.playbackRate = rate(); } catch (e) { }
    highlight(it.uid); updateProgress(); updateMediaMeta(it); msState("playing");
    if (P.playing) streamPlay();
    return true;
  }

  function streamEnded() {
    if (!STR.on || STR.list !== P.list || STR.swapping) return;
    var a = P.audio;
    if (STR.cur < STR.n) {
      // 当前 Blob 只含列表前一段（分块上限或抓取未跟上）：从下一段重建继续
      startStream(STR.k0 + STR.cur);
      return;
    }
    if (loopOn()) {
      if (shuffleOn()) {
        shuffle(P.units); expand(); P.i = 0;
        startStream(0);
        return;
      }
      P.i = 0;
      var it = P.list[0];
      if (it) { highlight(it.uid); updateProgress(); updateMediaMeta(it); }
      msState("playing");
      if (STR.k0 === 0) {
        P.seq++;
        try { a.currentTime = 0; } catch (e) { }
        streamPlay();
      } else startStream(0);
    } else stopPlay(true);
  }

  function startStream(startIdx) {
    var a = P.audio;
    if (!STREAM_OK || FORCE_OLD || STR.fallback || !P.list.length) { stepOld(); return; }
    streamDestroy();
    var list = P.list;
    var k0 = Math.max(0, Math.min(startIdx | 0, list.length - 1));
    STR.on = true; STR.list = list; STR.k0 = k0;
    STR.n = list.length - k0;
    STR.t0 = new Array(STR.n); STR.t1 = new Array(STR.n); STR.durEst = new Array(STR.n);
    STR.cur = 0; STR.cursor = 0; STR.fetchNext = 0; STR.fetching = 0;
    STR.bufs = {}; STR.op = ""; STR.opAt = 0; STR.opLen = 0; STR.opEnd = 0; STR.ended = false;
    STR.bytesAppended = 0; STR.removedTo = 0; STR.errConsec = 0; STR.aheadTarget = 0;
    STR.blobBytes = 0; STR.nextExt = 8; STR.chunkFull = false; STR.started = false;
    STR.swapping = false; STR.swapAt = 0; STR.startTimer = 0; STR.why = "";
    STR.born = Date.now();
    WD_STALL = 0;
    P.seq++;
    a._key = "__stream__";
    try { a.muted = false; a.playbackRate = rate(); } catch (e) { }
    if (P.playing) {
      var it = list[P.i] || list[k0];
      if (it) { highlight(it.uid); updateMediaMeta(it); }
      updateProgress();
      msState("playing");
    }
    // 先按目标预取；音频就绪后由 streamBuild 拼出首个 Blob 并起播
    streamPump();
  }

  function rate() { return parseFloat(el("rateSel").value) || 1; }
  function gapMs() { return parseInt(el("gapSel").value, 10) || 0; }
  function loopOn() { return el("loopChk").checked; }
  function shuffleOn() { var c = el("shuffleChk"); return !!(c && c.checked); }
  function mode() { return el("modeSel").value; }

  function unitsOf(gid, sec) {
    var out = [];
    // af = 阴性（第二形态）音频，仅 "X, a" 这类阴阳合写词条有
    sec.w.forEach(function (it, i) {
      out.push({ id: uid(gid, sec.no, "w", i), kind: "w", es: it[1], zh: it[0], ae: it[3], az: it[4], af: it[7] || "" });
    });
    sec.s.forEach(function (it, i) {
      out.push({ id: uid(gid, sec.no, "s", i), kind: "s", es: it[0], zh: it[1], ae: it[3], az: it[4], af: "" });
    });
    sec.e.forEach(function (it, i) {
      out.push({ id: uid(gid, sec.no, "e", i), kind: "e", es: it[1], zh: it[0], ae: it[3], az: it[4], af: it[7] || "" });
    });
    return out;
  }

  function collect(scope, cb) {
    if (scope === "sec") {
      loadParte(curParte().gid, function (d) {
        if (!d) { cb([]); return; }
        var sno = curSec().no, sec = null;
        for (var i = 0; i < d.secs.length; i++) if (d.secs[i].no === sno) sec = d.secs[i];
        cb(sec ? unitsOf(curParte().gid, sec) : []);
      });
    } else if (scope === "parte") {
      loadParte(curParte().gid, function (d) {
        if (!d) { cb([]); return; }
        var out = [];
        d.secs.forEach(function (s) { out = out.concat(unitsOf(d.gid, s)); });
        cb(out);
      });
    } else if (scope === "grupo") {
      var pt2 = META.grupos[state.g].partes.slice();
      loadPartes(pt2, function () {
        var out = [];
        pt2.forEach(function (pt) {
          var d = DATA[pt.gid]; if (!d) return;
          d.secs.forEach(function (s) { out = out.concat(unitsOf(pt.gid, s)); });
        });
        cb(out);
      });
    } else {
      loadAll(function () {
        var out = [];
        FLAT.forEach(function (f) {
          var d = DATA[f.gid]; if (!d) return;
          d.secs.forEach(function (s) { out = out.concat(unitsOf(f.gid, s)); });
        });
        cb(out);
      });
    }
  }

  // 阳性（原形）音频；有阴性形态时紧随其后播阴性
  function pushIt(L, u, lang) {
    L.push({ src: AUDIO + u.ae, uid: u.id, lang: lang, es: u.es, zh: u.zh });
    if (u.af) L.push({ src: AUDIO + u.af, uid: u.id, lang: lang, es: u.es, zh: u.zh });
  }

  function expand() {
    var m = mode(), L = [];
    if (m === "it-zh") {
      P.units.forEach(function (u) {
        pushIt(L, u, "it");
        L.push({ src: AUDIO + u.az, uid: u.id, lang: "zh", es: u.es, zh: u.zh });
      });
    } else if (m === "all-it-zh") {
      P.units.forEach(function (u) { pushIt(L, u, "it"); });
      P.units.forEach(function (u) { L.push({ src: AUDIO + u.az, uid: u.id, lang: "zh", es: u.es, zh: u.zh }); });
    } else if (m === "it-only") {
      P.units.forEach(function (u) { pushIt(L, u, "it"); });
    } else {
      P.units.forEach(function (u) { L.push({ src: AUDIO + u.az, uid: u.id, lang: "zh", es: u.es, zh: u.zh }); });
    }
    P.list = L; P.i = 0;
  }

  // 勾选「随机」时打乱词条顺序（只在这里洗一次，切播放模式不会重排）
  function buildUnits(scope, cb) {
    collect(scope, function (u) { P.units = shuffleOn() ? shuffle(u) : u; if (cb) cb(); });
  }

  function updateProgress() {
    var it = P.list[P.i];
    if (!it || !P.units.length) { el("plLabel").textContent = "未播放"; el("plBar").style.width = "0%"; return; }
    var ui = 0;
    for (var k = 0; k < P.units.length; k++) if (P.units[k].id === it.uid) { ui = k; break; }
    el("plBar").style.width = ((P.i + 1) / P.list.length * 100).toFixed(1) + "%";
    el("plLabel").textContent = "第 " + (ui + 1) + "/" + P.units.length + " 条 · "
      + (it.lang === "it" ? "意语" : "中文");
  }

  function highlight(uidStr) {
    clearHL();
    var t = document.getElementById(uidStr);
    if (!t) return;
    t.classList.add("cur");
    if (pageHidden()) return;   // 息屏/后台不触发布局与滚动
    var r = t.getBoundingClientRect();
    if (r.top < 90 || r.bottom > window.innerHeight - 130) {
      try { t.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { }
    }
  }
  function clearHL() {
    var old = document.querySelectorAll(".cur");
    for (var i = 0; i < old.length; i++) old[i].classList.remove("cur");
  }

  function preloadNext() {
    // 连播时预取后续若干条：命中内存缓存后切条零网络延迟
    for (var k = 1; k <= 5; k++) {
      var nx = P.list[P.i + k];
      if (nx) warmAudio(nx.src);
    }
  }

  /* ---------- 音频缓存 + 预热 ----------
     1) ACACHE：每段音频用 fetch 取回一次后转成 Blob URL 常驻内存（LRU，上限 600 条 / 16MB）。
        全盘连播 / 点读 / 例句 / 学习模式一律优先用缓存里的 Blob URL，不再发第二次请求：
        - 点击发音零等待，也不受静态资源缓存 10 分钟过期后需要回源校验（304 往返）的影响；
        - 息屏 / 切后台时网络可能被系统限流，内存里的音频仍能连续播放。
     2) 预热队列：并发 WARM_MAX 条、每条间隔 WARM_GAP；切节时丢弃上一节尚未开始的任务（gen 标记），
        连续快速切节不会积压几十条无效请求。 */
  var ACACHE = {}, ACACHE_Q = [], ACACHE_N = 0, ACACHE_BYTES = 0, ACACHE_CLK = 0;
  var ACACHE_MAX = 600, ACACHE_MAX_BYTES = 16 * 1024 * 1024;
  var WARM = {}, WARM_Q = [], WARM_RUN = 0, WARM_MAX = 8;
  var WARM_GAP = 20, WARM_NEXT = 0, WARM_TICK = 0, WARM_GEN = 0, WARM_START = 0;
  var FETCHING = {};   // 同一地址的在途请求只发一次：小节预热与连续流抓取共用

  function warmNow() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  // 取可播放地址：命中音频缓存返回 Blob URL（零网络），未命中返回原地址并触发预热
  function audioSrc(src) {
    if (!src) return src;
    var e = ACACHE[src];
    if (e) { e.at = ++ACACHE_CLK; return e.url; }
    warmAudio(src);
    return src;
  }
  function audioInUse(src) {
    if (P.audio && P.audio._key === src) return true;
    if (SAY && SAY.src === src) return true;
    return false;
  }
  // 超限时按最久未使用淘汰（正在播放 / 正在点读的那条不淘汰），Blob URL 延迟 30 秒再回收
  function evictAudio() {
    if (ACACHE_N <= ACACHE_MAX && ACACHE_BYTES <= ACACHE_MAX_BYTES) return;
    ACACHE_Q.sort(function (a, b) {
      return ((ACACHE[a] && ACACHE[a].at) || 0) - ((ACACHE[b] && ACACHE[b].at) || 0);
    });
    var keep = [];
    for (var i = 0; i < ACACHE_Q.length; i++) {
      var src = ACACHE_Q[i], e = ACACHE[src];
      if (!e) continue;
      if ((ACACHE_N > ACACHE_MAX || ACACHE_BYTES > ACACHE_MAX_BYTES) && !audioInUse(src)) {
        delete ACACHE[src]; delete WARM[src];
        ACACHE_N--; ACACHE_BYTES -= e.size;
        (function (u) { setTimeout(function () { try { URL.revokeObjectURL(u); } catch (x) { } }, 30000); })(e.url);
        continue;
      }
      keep.push(src);
    }
    ACACHE_Q = keep;
  }
  function putAudioBlob(src, blob) {
    if (!blob || blob.size < 64 || ACACHE[src]) return;
    try {
      var url = URL.createObjectURL(blob);
      ACACHE[src] = { url: url, size: blob.size, at: ++ACACHE_CLK, blob: blob };
      ACACHE_Q.push(src);
      ACACHE_N++; ACACHE_BYTES += blob.size;
      evictAudio();
    } catch (e) { }
  }
  function warmDone() { WARM_RUN--; pumpWarm(); }
  // 同一 src 的在途 Blob 请求共享：预热队列与连续流抓取复用同一次网络请求，不重复下载
  function fetchBlob(src) {
    var p = FETCHING[src];
    if (p) return p;
    p = fetch(src, { cache: "force-cache" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.blob();
    });
    FETCHING[src] = p;
    p.then(function (b) {
      delete FETCHING[src];
      try { putAudioBlob(src, b); } catch (e) { }
    }, function () { delete FETCHING[src]; });
    return p;
  }
  function fetchAudio(src) {
    fetchBlob(src).then(function (b) {
      putAudioBlob(src, b);
      warmDone();
    }, function () {
      delete WARM[src];   // 失败不永久拉黑，之后可重试
      warmDone();
    });
  }
  function pumpWarm() {
    var now = warmNow();
    while (WARM_RUN < WARM_MAX && WARM_Q.length && now >= WARM_NEXT) {
      var item = WARM_Q.shift();
      if (ACACHE[item.src]) continue;
      WARM_NEXT = now + WARM_GAP;
      WARM_RUN++;
      fetchAudio(item.src);
    }
    if (WARM_Q.length && WARM_RUN < WARM_MAX && !WARM_TICK) {
      WARM_TICK = setTimeout(function () { WARM_TICK = 0; pumpWarm(); },
        Math.max(15, WARM_NEXT - now));
    }
  }
  // 立即入队并插到队首（播放预取 / 点读 / 学习模式用，优先于小节的批量预热）
  function warmAudio(src) {
    if (!src || WARM[src] || ACACHE[src]) return;
    WARM[src] = true;
    WARM_Q.unshift({ src: src, gen: 0 });
    pumpWarm();
  }
  // 丢弃上一节尚未开始的小节预热项（已发出的请求无法撤回，最多 WARM_MAX 条）
  function dropSectionWarm() {
    for (var i = WARM_Q.length - 1; i >= 0; i--) {
      if (WARM_Q[i].gen) { delete WARM[WARM_Q[i].src]; WARM_Q.splice(i, 1); }
    }
  }
  // 进入某小节后预取该节全部音频（意/中/阴性形态），使点击发音与连播即时零等待。
  // 延迟 300ms 才真正入队：连续快速切节时上一节的预热根本不会发出。
  function preloadSectionAudio(sec) {
    if (!sec) return;
    WARM_GEN++;
    var gen = WARM_GEN;
    dropSectionWarm();
    clearTimeout(WARM_START);
    WARM_START = setTimeout(function () {
      if (gen !== WARM_GEN) return;
      var list = [];
      ["w", "s", "e"].forEach(function (k) {
        (sec[k] || []).forEach(function (it) {
          if (!Array.isArray(it)) return;
          if (it[3]) list.push(AUDIO + it[3]);
          if (it[4]) list.push(AUDIO + it[4]);
          if (it[7]) list.push(AUDIO + it[7]); // 阴性形态音频
        });
      });
      list.forEach(function (src) {
        if (!WARM[src] && !ACACHE[src]) { WARM[src] = true; WARM_Q.push({ src: src, gen: gen }); }
      });
      pumpWarm();
    }, 300);
  }

  function step() {
    if (!P.playing) return;
    if (STREAM_OK && !FORCE_OLD && !STR.fallback) {
      if (STR.on && STR.list === P.list) { stepStream(); return; }
      startStream(P.i);
      return;
    }
    stepOld();
  }
  function stepStream() {
    if (!P.playing) return;
    if (P.i >= P.list.length) {
      if (loopOn()) {
        if (shuffleOn()) { shuffle(P.units); expand(); P.i = 0; startStream(0); return; }
        P.i = 0; startStream(0); return;
      }
      stopPlay(true); return;
    }
    if (streamPlayIndex(P.i)) return;
    startStream(P.i);
  }
  function stepOld() {
    if (!P.playing) return;
    if (P.i >= P.list.length) {
      if (loopOn()) {
        // 循环时若开了随机，重新洗牌，避免每轮顺序都一样
        if (shuffleOn()) { shuffle(P.units); expand(); }
        P.i = 0;
      } else { stopPlay(true); return; }
    }
    var it = P.list[P.i];
    if (!it) { stopPlay(true); return; }
    var a = P.audio;
    var seq = ++P.seq;
    clearTimeout(P.timer); P.timer = null;
    clearRetry();
    P.retryN = 0; P.blocked = false;
    try { a.pause(); } catch (e) { }
    try { a.muted = false; } catch (e) { }
    // 始终复用同一个常驻 <audio>：换 src 触发加载，但命中的是已经 fetch 预热的 HTTP 缓存
    a._key = it.src;
    try { a.src = audioSrc(it.src); } catch (e) { }
    try { a.playbackRate = rate(); } catch (e) { }
    highlight(it.uid);
    updateProgress();
    updateMediaMeta(it);
    msState("playing");
    var pr = null;
    try { pr = a.play(); } catch (e) { pr = null; }
    if (pr && pr.catch) pr.catch(function (err) { onPlayReject(seq, err); });
    preloadNext();
  }

  function advance() {
    P.i++;
    clearTimeout(P.timer); P.timer = null;
    var g = gapMs();
    // 息屏/切后台时系统会冻结定时器：跳过条目间隔，立即同步连播下一条，保持音频流持续
    if (g > 0 && !pageHidden()) {
      P.timer = setTimeout(function () { P.timer = null; if (P.playing) step(); }, g);
    } else {
      step();
    }
  }

  function doStart() {
    if (!P.list.length) {
      P.playing = false;
      el("playBtn").classList.remove("playing");
      var sc = el("scopeSel").value, nm = { all: "全书", grupo: "本篇", parte: "本大类", sec: "本节" }[sc] || "该范围";
      el("plLabel").textContent = nm + "暂无内容";
      return;
    }
    if (P.i >= P.list.length) P.i = 0;
    sayStop();
    P.playing = true;
    P.err = 0; P.blocked = false; P.retryN = 0;
    clearRetry();
    el("playBtn").classList.add("playing");
    clearTimeout(P.timer); P.timer = null;
    step();
  }

  // 当前选择的播放范围覆盖哪一块内容（用于判断翻小节时是否应继续播放）
  function scopeCover() {
    return { scope: el("scopeSel").value, g: state.g, gid: curParte().gid, sno: curSec().no };
  }
  function playCoversCurrent() {
    if (!P.playing || !P.cover) return false;
    var cv = P.cover;
    if (cv.scope === "all") return true;
    if (cv.scope === "grupo") return cv.g === state.g;
    if (cv.scope === "parte") return cv.gid === curParte().gid;
    return cv.gid === curParte().gid && cv.sno === curSec().no;
  }
  function startPlay() {
    if (P.dirty || !P.list.length) {
      var sc = el("scopeSel").value;
      var cover = scopeCover();
      el("plLabel").textContent = sc === "all" ? "正在准备全书播放…"
        : sc === "grupo" ? "正在准备本篇播放…"
        : sc === "parte" ? "正在准备本大类播放…" : "准备中…";
      buildUnits(sc, function () { P.dirty = false; P.cover = cover; expand(); doStart(); });
    } else doStart();
  }

  function pausePlay() {
    P.playing = false;
    P.blocked = false;
    el("playBtn").classList.remove("playing");
    clearTimeout(P.timer); P.timer = null;
    clearRetry();
    P.seq++;
    try { P.audio.pause(); } catch (e) { }
    msState("paused");
  }

  function stopPlay(finished) {
    pausePlay();
    sayStop();
    if (STR.on) streamDestroy();
    P.i = 0; P.dirty = true; P.err = 0; P.retryN = 0;
    el("plBar").style.width = finished ? "100%" : "0%";
    el("plLabel").textContent = "未播放";
    clearHL();
  }

  // 暂停后继续：不从头重播当前条目，而是接着暂停处播（跳条/换范围/停止后仍从头开始）
  function tryResumePaused() {
    if (P.dirty || !P.list.length) return false;
    var a = P.audio;
    if (STR.on && STR.list === P.list) {
      if (!a.paused || a.ended) return false;
      if (!(a.currentTime > 0.05)) return false;
      // 暂停期间跳条 / 改了列表 → 流与 P.i 对不上，丢弃后从新条目重建
      if (streamTimeToIndex(a.currentTime) !== P.i) { streamDestroy(); return false; }
      P.playing = true;
      P.err = 0; P.retryN = 0; P.blocked = false;
      clearRetry();
      sayStop();
      el("playBtn").classList.add("playing");
      var sit = P.list[P.i];
      if (sit) { highlight(sit.uid); updateProgress(); updateMediaMeta(sit); }
      msState("playing");
      resumeNow();
      return true;
    }
    if (STR.on) streamDestroy();
    var it = P.list[P.i];
    if (!it || a._key !== it.src) return false;
    if (!a.paused || a.ended) return false;
    if (!(a.currentTime > 0.05)) return false;
    P.playing = true;
    P.err = 0; P.retryN = 0; P.blocked = false;
    clearRetry();
    sayStop();
    el("playBtn").classList.add("playing");
    highlight(it.uid); updateProgress(); updateMediaMeta(it);
    msState("playing");
    resumeNow();
    return true;
  }

  function togglePlay() {
    if (P.playing) {
      // 被浏览器拦截时，点播放键 = 恢复而非暂停
      if (P.blocked) { P.retryN = 0; P.blocked = false; resumeNow(); return; }
      pausePlay();
    } else {
      if (P.unlocked && tryResumePaused()) return;
      unlockAudio();
      startPlay();
    }
  }

  function jumpUnit(delta) {
    if (!P.units.length || !P.list.length || P.dirty) {
      var cover = scopeCover();
      buildUnits(el("scopeSel").value, function () {
        P.dirty = false; P.cover = cover; expand(); jumpUnit(delta);
      });
      return;
    }
    var curUid = P.list[P.i] ? P.list[P.i].uid : null, ui = 0;
    for (var k = 0; k < P.units.length; k++) if (P.units[k].id === curUid) { ui = k; break; }
    ui = Math.max(0, Math.min(P.units.length - 1, ui + delta));
    var target = P.units[ui].id, ni = -1;
    for (var j = 0; j < P.list.length; j++) if (P.list[j].uid === target) { ni = j; break; }
    if (ni < 0) return;
    P.i = ni;
    if (P.playing) {
      clearTimeout(P.timer); P.timer = null;
      clearRetry(); P.blocked = false; P.err = 0;
      step();
    }
    else { highlight(target); updateProgress(); }
  }

  /* ---------- 手动点读：复用同一个播放器元素 ----------
     旧实现每次点读都 new Audio()：连点两下会两路声音叠加；全盘播放时点读又会与播放器同时出声。
     现在：同一时间只有一路点读（新点读会接管并停掉上一条）；点读时若全盘正在播放先暂停。 */
  var SAY = { a: null, tok: 0, btn: null, src: "" };
  function sayEl() {
    if (!SAY.a) {
      SAY.a = new Audio();
      try { SAY.a.preload = "auto"; } catch (e) { }
    }
    return SAY.a;
  }
  function sayBtnOn(btn) {
    if (SAY.btn && SAY.btn !== btn) SAY.btn.classList.remove("on");
    SAY.btn = btn || null;
    if (btn) btn.classList.add("on");
  }
  function sayClear(tok) {
    if (tok != null && tok !== SAY.tok) return;
    SAY.src = "";
    if (SAY.btn) { SAY.btn.classList.remove("on"); SAY.btn = null; }
  }
  function sayStop() {
    SAY.tok++;
    sayClear();
    try { if (SAY.a) SAY.a.pause(); } catch (e) { }
  }
  function sayLoad(a, src) {
    var u = audioSrc(src);
    if (a._sayKey === src && a._sayUrl === u) { try { a.currentTime = 0; } catch (e) { } }
    else { a._sayKey = src; a._sayUrl = u; a.src = u; }
  }
  function say(src, btn) {
    if (!src) return;
    if (P.playing) pausePlay();          // 避免与全盘播放两路声音重叠
    var a = sayEl(), tok = ++SAY.tok;
    sayBtnOn(btn);
    SAY.src = src;
    try { a.pause(); } catch (e) { }
    a.onended = a.onerror = function () { sayClear(tok); };
    try { a.playbackRate = rate(); } catch (e) { }
    sayLoad(a, src);
    var pr = null;
    try { pr = a.play(); } catch (e) { }
    if (pr && pr.catch) pr.catch(function () { sayClear(tok); });
  }

  /* 依次播放多段音频（用于阴阳两种形态连读） */
  function saySeq(srcs, btn) {
    if (!srcs || !srcs.length) return;
    if (P.playing) pausePlay();
    var a = sayEl(), tok = ++SAY.tok, i = 0;
    sayBtnOn(btn);
    function next() {
      if (tok !== SAY.tok) return;
      if (i >= srcs.length) { sayClear(tok); return; }
      var s = srcs[i++], done = false;
      function nxt() {
        if (done || tok !== SAY.tok) return;
        done = true;
        a.onended = a.onerror = null;
        next();
      }
      SAY.src = s;
      try { a.pause(); } catch (e) { }
      a.onended = nxt; a.onerror = nxt;
      try { a.playbackRate = rate(); } catch (e) { }
      sayLoad(a, s);
      var pr = null;
      try { pr = a.play(); } catch (e) { }
      if (pr && pr.catch) pr.catch(nxt);
    }
    next();
  }

  /* 点读（事件委托） */
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-a]") : null;
    if (!t) return;
    var src = t.getAttribute("data-a");
    if (!src) return;
    if (t.classList.contains("spk")) {
      e.stopPropagation();
      var a2 = t.getAttribute("data-a2");
      if (a2) saySeq([src, a2], t); else say(src, t);
    }
    else say(src, null);
  });

  /* ---------- 搜索 ---------- */
  var searchTimer = null, searchTok = 0, SINDEX = null;
  // 搜索索引只构建一次：预先算好去重音小写串，避免每次按键对一万多条内容重复 normalize（输入不再卡顿）
  function buildSearchIndex() {
    SINDEX = [];
    FLAT.forEach(function (f) {
      var d = DATA[f.gid]; if (!d) return;
      d.secs.forEach(function (s) {
        function add(es, zh, pos) {
          SINDEX.push({ es: es, zh: zh, pos: pos, ef: foldAcc(es), zf: foldAcc(zh), f: f, s: s, kind: "" });
        }
        s.w.forEach(function (x) { add(x[1], x[0], x[2]); });
        s.e.forEach(function (x) { add(x[1], x[0], x[2]); });
        s.s.forEach(function (x) { add(x[0], x[1], x[2]); });
      });
    });
  }
  function doSearch(q) {
    q = (q || "").trim().toLowerCase();
    // 防抖等待期间用户又改词/清空输入：丢弃这次过期查询，避免旧结果闪回
    if (q !== (el("search").value || "").trim().toLowerCase()) return;
    var fq = foldAcc(q);
    var box = el("searchResults");
    var tok = ++searchTok;
    if (!q) { box.classList.add("hidden"); content.classList.remove("hidden"); return; }
    loadAll(function () {
      if (tok !== searchTok) return;       // 期间又改了关键词或清空了搜索，丢弃过期结果
      if (!SINDEX) buildSearchIndex();
      var res = [], seen = {}, total = 0, i, x;
      for (i = 0; i < SINDEX.length; i++) {
        x = SINDEX[i];
        if (x.ef.indexOf(fq) < 0 && x.zf.indexOf(fq) < 0) continue;
        var k = x.es + "|" + x.zh;
        if (seen[k]) continue; seen[k] = 1;
        total++;
        if (res.length < 300) res.push(x);
      }
      /* 全局全书：章节标题(sec.name)与分册标题(parte.name)也纳入搜索 */
      FLAT.forEach(function (f) {
        var d = DATA[f.gid]; if (!d) return;
        var parteName = f.name || "";
        var parte = META.grupos[f.g] && META.grupos[f.g].partes[f.p];
        var firstSecNo = parte && parte.secs[0] ? parte.secs[0].no : null;
        if (parteName && firstSecNo != null && foldAcc(parteName).indexOf(fq) >= 0) {
          var kp = "parte|" + f.gid;
          if (!seen[kp]) {
            seen[kp] = 1; total++;
            if (res.length < 300) res.push({ es: parteName, zh: "", pos: "", f: f, s: d.secs[0] || { no: firstSecNo }, kind: "parte", sno: firstSecNo });
          }
        }
        d.secs.forEach(function (s) {
          var secName = s.name || "";
          if (secName && foldAcc(secName).indexOf(fq) >= 0) {
            var ksec = "sec|" + f.gid + "|" + s.no;
            if (!seen[ksec]) {
              seen[ksec] = 1; total++;
              if (res.length < 300) res.push({ es: secName, zh: "", pos: "", f: f, s: s, kind: "sec" });
            }
          }
        });
      });
      var h = '<div class="sr-head">找到 ' + total + ' 条'
        + (total > 300 ? "（仅显示前 300 条）" : "") + '</div>';
      res.forEach(function (r) {
        var gid = r.f.gid, sno = (r.kind === "parte" && r.sno != null) ? r.sno : r.s.no;
        var tag = r.kind === "sec" ? '<span class="sr-tag sr-tag-sec">章节</span>'
                : r.kind === "parte" ? '<span class="sr-tag sr-tag-parte">分册</span>' : "";
        h += '<div class="sr-item' + (r.kind ? " sr-" + r.kind : "") + '" data-gid="' + gid + '" data-sno="' + sno + '">'
          + tag
          + '<span class="sr-es">' + esc(r.es) + '</span>'
          + (r.zh ? '<span class="sr-zh">' + esc(r.zh) + '</span>' : '')
          + '<span class="sr-pos">Parte ' + r.f.no + ' · ' + esc(r.f.name) + '</span></div>';
      });
      if (!total) h += '<div class="empty">没有匹配的内容</div>';
      box.innerHTML = h;
      box.classList.remove("hidden");
      content.classList.add("hidden");
      box.querySelectorAll(".sr-item").forEach(function (it) {
        it.onclick = function () {
          gotoSec(parseInt(it.getAttribute("data-gid"), 10),
                  parseInt(it.getAttribute("data-sno"), 10));
        };
      });
    });
  }

  function gotoSec(gid, sno) {
    for (var i = 0; i < FLAT.length; i++) {
      if (FLAT[i].gid !== gid) continue;
      var secs = META.grupos[FLAT[i].g].partes[FLAT[i].p].secs;
      for (var j = 0; j < secs.length; j++) {
        if (secs[j].no === sno) {
          state.g = FLAT[i].g; state.p = FLAT[i].p; state.s = j; savePos();
          el("search").value = "";
          el("searchResults").classList.add("hidden");
          content.classList.remove("hidden");
          render(); return;
        }
      }
    }
  }

  /* ---------- 初始化 ---------- */
  /* 实测播放条真实高度写入 --player-h，避免移动端固定播放条遮住侧栏目录底部 */
  function fitPlayerH() {
    var pl = el("player");
    if (!pl) return;
    var h = pl.getBoundingClientRect().height;
    if (h > 0) document.documentElement.style.setProperty("--player-h", h + "px");
  }

  /* 空闲时逐个大类预取词库脚本（50 个文件合计 <1MB）：切节时直接从内存 DATA 渲染，
     不再出现点一下要等 data/sec/*.js 下载的空档。当前篇剩余大类优先，其后按顺序补齐其余。 */
  function prefetchData() {
    var curG = state.g, curGid = curParte().gid;
    var order = [], i;
    META.grupos[curG].partes.forEach(function (pt) { order.push(pt); });
    FLAT.forEach(function (f) { if (f.g !== curG) order.push(f); });
    var start = 0;
    for (i = 0; i < order.length; i++) if (order[i].gid === curGid) { start = i + 1; break; }
    order = order.slice(start).concat(order.slice(0, start));

    var idx = 0;
    function idle(fn) {
      if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: 1200 });
      else setTimeout(fn, 60);
    }
    function step() {
      while (idx < order.length && DATA[order[idx].gid]) idx++;
      if (idx >= order.length) return;
      var pt = order[idx++];
      loadParte(pt.gid, function () { idle(step); });
    }
    idle(step);
  }

  function init() {
    buildFlat();
    loadLS();
    el("bookTitle").textContent = META.title || "意大利语单词随身背";
    el("bookAuthor").textContent = META.author || "";
    renderToc();

    el("toc").addEventListener("click", function (e) {
      if (!e.target.closest) return;
      var gh = e.target.closest(".grupo-hd");
      if (gh) {
        var gi = parseInt(gh.getAttribute("data-g"), 10);
        var item = gh.parentElement;
        item.classList.toggle("open");
        if (item.classList.contains("open") && gi !== state.g) {
          state.g = gi; state.p = 0; state.s = 0; savePos(); render();
        }
        return;
      }
      var ph = e.target.closest(".parte-hd");
      if (ph) {
        var pgi = parseInt(ph.getAttribute("data-g"), 10);
        var ppi = parseInt(ph.getAttribute("data-p"), 10);
        var pitem = ph.parentElement;
        var wasOpen = pitem.classList.contains("open");
        var allP = pitem.parentElement.querySelectorAll(".parte-item");
        for (var k = 0; k < allP.length; k++) allP[k].classList.remove("open");
        if (!wasOpen || !(pgi === state.g && ppi === state.p)) {
          pitem.classList.add("open");
          state.g = pgi; state.p = ppi; state.s = 0; savePos(); render();
        }
        return;
      }
      var si = e.target.closest(".sec-item");
      if (si) {
        var tg = parseInt(si.getAttribute("data-g"), 10);
        var tp = parseInt(si.getAttribute("data-p"), 10);
        var ts = parseInt(si.getAttribute("data-s"), 10);
        closeSide();
        if (tg === state.g && tp === state.p && ts === state.s) return;   // 重复点当前小节不重渲染（不打断播放）
        state.g = tg; state.p = tp; state.s = ts;
        savePos(); render();
      }
    });

    el("playBtn").onclick = togglePlay;
    el("prevBtn").onclick = function () { jumpUnit(-1); };
    el("nextBtn").onclick = function () { jumpUnit(1); };
    // 切换播放顺序：保留当前词条位置并立即按新顺序续播（旧实现只重建列表不通知播放器，播放会静默卡死）
    el("modeSel").onchange = function () {
      var curUid = P.list[P.i] ? P.list[P.i].uid : null, was = P.playing;
      if (!P.units.length) { P.dirty = true; updateProgress(); return; }
      expand();
      if (curUid) {
        for (var k = 0; k < P.list.length; k++) if (P.list[k].uid === curUid) { P.i = k; break; }
      }
      P.dirty = false;
      if (was) {
        clearTimeout(P.timer); P.timer = null;
        clearRetry(); P.blocked = false; P.err = 0;
        step();
      } else { if (STR.on) streamDestroy(); updateProgress(); }
    };
    // 切换播放范围：播放中则按新范围立即继续播
    el("scopeSel").onchange = function () {
      var was = P.playing;
      P.dirty = true; P.i = 0;
      if (was) { pausePlay(); startPlay(); }
      else { if (STR.on) streamDestroy(); updateProgress(); }
    };
    el("shuffleChk").onchange = function () {
      var was = P.playing;
      P.dirty = true; P.i = 0;
      if (was) { pausePlay(); startPlay(); }   // 重新收集并按新顺序洗牌
      else { if (STR.on) streamDestroy(); updateProgress(); }
    };
    el("rateSel").onchange = function () {
      try { P.audio.playbackRate = rate(); } catch (e) { }
    };
    el("plBar").parentElement.onclick = function (e) {
      if (!P.list.length) return;
      var r = this.getBoundingClientRect();
      var pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      P.i = Math.min(P.list.length - 1, Math.floor(pct * P.list.length));
      if (P.playing) {
        clearTimeout(P.timer); P.timer = null;
        clearRetry(); P.blocked = false; P.err = 0;
        step();
      } else updateProgress();
    };

    el("search").addEventListener("input", function () {
      clearTimeout(searchTimer);
      var v = this.value;
      searchTimer = setTimeout(function () { doSearch(v); }, 220);
    });
    el("searchClear").onclick = function () {
      clearTimeout(searchTimer);
      searchTok++;
      el("search").value = "";
      el("searchResults").classList.add("hidden");
      content.classList.remove("hidden");
    };

    el("themeBtn").onclick = function () {
      state.theme = state.theme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", state.theme);
      localStorage.setItem(LS_THEME, state.theme);
    };
    el("helpBtn").onclick = function () { el("helpModal").classList.remove("hidden"); };
    el("pronBtn").onclick = function () {
      document.body.classList.toggle("hide-pron");
      var on = !document.body.classList.contains("hide-pron");
      localStorage.setItem("sv15000_pron", on ? "1" : "0");
    };
    if (localStorage.getItem("sv15000_pron") === "0")
      document.body.classList.add("hide-pron");
    el("helpClose").onclick = function () { el("helpModal").classList.add("hidden"); };
    el("helpModal").onclick = function (e) { if (e.target === this) this.classList.add("hidden"); };
    el("exportBtn").onclick = exportProgress;
    el("importFile").onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) importProgress(f);
      e.target.value = "";
    };

    var openSide = function () { el("sidebar").classList.add("show"); el("scrim").classList.remove("hidden"); };
    function closeSide() { el("sidebar").classList.remove("show"); el("scrim").classList.add("hidden"); }
    window.closeSide = closeSide;
    el("menuBtn").onclick = openSide;
    el("menuBtn2").onclick = openSide;
    el("scrim").onclick = closeSide;

    document.addEventListener("keydown", function (e) {
      if (study.active) {
        if (study.mode === "card") {
          var back = el("studyBody").querySelector(".back");
          if (e.key === " ") {
            e.preventDefault();
            if (back) grade(true);
            else if (study.cur) flipCard(study.cur, el("studyBody"), el("studyFoot"));
          } else if (e.key === "ArrowRight") { e.preventDefault(); if (back) grade(true); }
          else if (e.key === "ArrowLeft") { e.preventDefault(); if (back) grade(false); }
        }
        return;
      }
      var tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") {
        if (e.key === "Escape") e.target.blur();
        return;
      }
      if (e.key === " ") { e.preventDefault(); togglePlay(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); jumpUnit(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); jumpUnit(1); }
      else if (e.key === "/") { e.preventDefault(); el("search").focus(); }
    });

    // 息屏 / 切后台瞬间若正处在条目间隔定时器里：立即连播下一条，避免定时器被系统冻结；
    // 回到前台 / 重新获得焦点时，若声音在后台被系统暂停则从当前条目原位置继续
    function wakeResume() {
      if (!P.playing) return;
      P.retryN = 0; clearRetry();
      if (P.timer) return;
      var a = P.audio;
      if (P.blocked || a.paused) { P.blocked = false; resumeNow(); }
    }
    document.addEventListener("visibilitychange", function () {
      if (!P.playing) return;
      if (pageHidden()) {
        if (P.timer) { clearTimeout(P.timer); P.timer = null; step(); }
        if (STR.on && STR.list === P.list) { STR.aheadTarget = STREAM_AHEAD_HIDDEN; streamPump(); }
      } else {
        if (STR.on) STR.aheadTarget = 0;
        wakeResume();
      }
    });
    window.addEventListener("focus", wakeResume);
    window.addEventListener("pageshow", wakeResume);
    bindEngine();
    setupMediaSession();
    setInterval(watchdog, 1500);

    prefetchData();

    initStudy();
    render();

    fitPlayerH();
    if (window.ResizeObserver) { try { new ResizeObserver(fitPlayerH).observe(el("player")); } catch (e) { } }
    window.addEventListener("resize", fitPlayerH);
    window.addEventListener("orientationchange", fitPlayerH);
    window.addEventListener("load", fitPlayerH);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  /* ============ 学习模式：闪卡 / 测验 + SRS 间隔重复 ============ */
  function loadSRS() { try { study.srs = JSON.parse(localStorage.getItem(LS_SRS) || "{}"); } catch (e) { study.srs = {}; } }
  function saveSRS() { try { localStorage.setItem(LS_SRS, JSON.stringify(study.srs)); } catch (e) { } }
  function srsUpdate(u, known) {
    var r = study.srs[u] || { b: 0, due: 0, reps: 0, lap: 0 };
    r.reps = (r.reps || 0) + 1;
    if (known) { r.b = Math.min((r.b || 0) + 1, SRS_INT.length - 1); r.lap = 0; }
    else { r.lap = (r.lap || 0) + 1; r.b = 0; }
    r.due = Date.now() + (SRS_INT[r.b] || 0);
    study.srs[u] = r; saveSRS();
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function studySections(scope, cb) {
    if (scope === "sec") {
      loadParte(curParte().gid, function (d) {
        if (!d) { cb([]); return; }
        var sec = null;
        for (var i = 0; i < d.secs.length; i++) if (d.secs[i].no === curSec().no) sec = d.secs[i];
        cb(sec ? [{ gid: curParte().gid, sec: sec }] : []);
      });
    } else if (scope === "parte") {
      loadParte(curParte().gid, function (d) {
        cb(d ? d.secs.map(function (s) { return { gid: curParte().gid, sec: s }; }) : []);
      });
    } else if (scope === "grupo") {
      var pts = META.grupos[state.g].partes.slice();
      loadPartes(pts, function () {
        var list = [];
        pts.forEach(function (pt) {
          var d = DATA[pt.gid]; if (!d) return;
          d.secs.forEach(function (s) { list.push({ gid: pt.gid, sec: s }); });
        });
        cb(list);
      });
    } else {
      loadAll(function () {
        var list = [];
        FLAT.forEach(function (f) {
          var d = DATA[f.gid]; if (!d) return;
          d.secs.forEach(function (s) { list.push({ gid: f.gid, sec: s }); });
        });
        cb(list);
      });
    }
  }
  function buildStudyItems(scope, cb) {
    studySections(scope, function (pairs) {
      var out = [];
      pairs.forEach(function (p) {
        ["w", "e", "s"].forEach(function (kind) {
          p.sec[kind].forEach(function (it, i) {
            out.push({
              uid: uid(p.gid, p.sec.no, kind, i), kind: kind,
              es: it[(kind === "s" ? 0 : 1)], zh: it[(kind === "s" ? 1 : 0)],
              ae: it[3], az: it[4], py: it[5], ipa: it[6],
              af: (kind === "s" ? "" : (it[7] || "")), fem: (kind === "s" ? "" : (it[8] || "")),
              src: (kind === "s" ? (it[2] || "") : "")
            });
          });
        });
      });
      cb(out);
    });
  }

  function startStudy() {
    stopPlay();
    study.active = true;
    study.scope = el("studyScope").value;
    study.mode = (document.querySelector(".stab.active") || { getAttribute: function () { return "card"; } })
      .getAttribute("data-smode");
    study.dueOnly = el("studyDue").checked;
    el("study").classList.remove("hidden");
    document.body.classList.add("study-on");
    buildStudyItems(study.scope, function (items) {
      if (study.mode === "quiz" || study.mode === "spell") items = items.filter(function (x) { return x.kind !== "s"; });
      if (study.dueOnly) {
        var due = items.filter(function (it) { var r = study.srs[it.uid]; return !r || r.due <= Date.now(); });
        if (due.length) items = due;
      }
      if (el("studyShuffle").checked) shuffle(items);
      study.items = items; study.i = 0; study.total = items.length;
      study.known = 0; study.unknown = 0; study.cur = null;
      if (!items.length) {
        el("studyBody").innerHTML = '<div class="empty">本节暂无可学习词条</div>';
        el("studyFoot").innerHTML = "";
        return;
      }
      renderStudy();
    });
  }

  function renderStudy() {
    if (study.i >= study.items.length) { renderStudyDone(); return; }
    // 预取当前及后续若干张卡的音频，使翻卡/朗读即时响应
    for (var si = study.i; si < Math.min(study.i + 5, study.items.length); si++) {
      var cit = study.items[si];
      if (cit.ae) warmAudio(AUDIO + cit.ae);
      if (cit.az) warmAudio(AUDIO + cit.az);
      if (cit.af) warmAudio(AUDIO + cit.af);
    }
    study.cur = study.items[study.i];
    if (study.mode === "card") renderCard(study.cur, el("studyBody"), el("studyFoot"));
    else if (study.mode === "spell") renderSpell(study.cur, el("studyBody"), el("studyFoot"));
    else renderQuiz(study.cur, el("studyBody"), el("studyFoot"));
  }

  function renderCard(it, body, foot) {
    body.innerHTML = '<div class="card-face front">'
      + '<div class="cf-es">' + esc(it.es) + '</div>'
      + (it.ipa ? '<div class="cf-ipa">/' + esc(it.ipa) + '/</div>' : '')
      + '<button class="cf-spk spk" data-a="' + AUDIO + it.ae + '"'
      + (it.af ? ' data-a2="' + AUDIO + it.af + '" title="意语发音（阳性→阴性）"' : ' title="意语发音"')
      + '>🔊 意语</button>'
      + (it.af ? '<div class="cf-fem">♀ ' + esc(it.fem || "") + '</div>' : '')
      + '<div class="cf-hint">点击卡片或按空格翻面</div></div>';
    body.onclick = function (e) { if (e.target.closest(".spk")) return; flipCard(it, body, foot); };
    foot.innerHTML = '<div class="study-prog">' + (study.i + 1) + ' / ' + study.total + '</div>'
      + '<button class="btn primary" id="sFlip">翻面看中文</button>';
    el("sFlip").onclick = function (e) { e.stopPropagation(); flipCard(it, body, foot); };
  }
  function flipCard(it, body, foot) {
    body.onclick = null;
    body.innerHTML = '<div class="card-face back">'
      + '<div class="cf-zh">' + esc(it.zh) + '</div>'
      + (it.py ? '<div class="cf-py">' + esc(it.py) + '</div>' : '')
      + '<button class="cf-spk spk" data-a="' + AUDIO + it.az + '" title="中文发音">🔊 中文</button>'
      + (it.kind === "s" && it.src ? '<div class="cf-src">' + esc(it.src) + '</div>' : '')
      + '</div>';
    foot.innerHTML = '<div class="study-prog">' + (study.i + 1) + ' / ' + study.total + '</div>'
      + '<button class="btn s-unknown" id="sUnknown">不认识</button>'
      + '<button class="btn primary s-known" id="sKnown">认识</button>';
    el("sKnown").onclick = function () { grade(true); renderStudy(); };
    el("sUnknown").onclick = function () { grade(false); renderStudy(); };
  }

  function renderQuiz(it, body, foot) {
    body.onclick = null;
    var pool = study.items.filter(function (x) { return x.uid !== it.uid && x.kind !== "s"; });
    shuffle(pool);
    var seen = {}, opts = [];
    function add(o) { if (!seen[o]) { seen[o] = 1; opts.push(o); } }
    add(it.es);
    for (var k = 0; k < pool.length && opts.length < 4; k++) add(pool[k].es);
    shuffle(opts);
    body.innerHTML = '<div class="quiz-prompt"><div class="qp-zh">' + esc(it.zh) + '</div>'
      + (it.py ? '<div class="qp-py">' + esc(it.py) + '</div>' : '')
      + '<button class="cf-spk spk" data-a="' + AUDIO + it.az + '" title="中文发音">🔊 中文</button></div>'
      + '<div class="quiz-opts">' + opts.map(function (o) {
        return '<button class="qopt" data-es="' + esc(o) + '">' + esc(o) + '</button>';
      }).join("") + '</div>';
    body.querySelectorAll(".qopt").forEach(function (b) {
      b.onclick = function () {
        var chosen = b.getAttribute("data-es"), correct = (chosen === it.es);
        body.querySelectorAll(".qopt").forEach(function (x) {
          x.disabled = true;
          if (x.getAttribute("data-es") === it.es) x.classList.add("correct");
          else if (x === b) x.classList.add("wrong");
        });
        if (it.af) saySeq([AUDIO + it.ae, AUDIO + it.af], null); else say(AUDIO + it.ae, null);
        grade(correct);
        setTimeout(renderStudy, 1200);
      };
    });
    foot.innerHTML = '<div class="study-prog">' + (study.i + 1) + ' / ' + study.total + '</div>';
  }

  function renderSpell(it, body, foot) {
    body.onclick = null;
    body.innerHTML = '<div class="spell-prompt"><div class="sp-zh">' + esc(it.zh) + '</div>'
      + (it.py ? '<div class="sp-py">' + esc(it.py) + '</div>' : '')
      + '<button class="cf-spk spk" data-a="' + AUDIO + it.az + '" title="中文发音">🔊 中文</button></div>'
      + '<div class="spell-input"><input type="text" id="spellInput" placeholder="输入意语单词…" autocomplete="off">'
      + '<button class="btn primary" id="spellCheck">检查</button></div>'
      + '<div class="spell-feedback" id="spellFeedback"></div>';
    var input = el("spellInput");
    input.focus();
    function check() {
      var val = input.value.trim().toLowerCase();
      var ans = (it.es || "").trim().toLowerCase();
      var fb = el("spellFeedback");
      if (!val) { fb.textContent = "请输入单词"; fb.className = "spell-feedback"; return; }
      if (val === ans) {
        fb.className = "spell-feedback ok";
        fb.innerHTML = '✓ 正确 · <b>' + esc(it.es) + '</b>'
          + (it.ipa ? ' <span class="sp-ipa">/' + esc(it.ipa) + '/</span>' : '');
      } else {
        fb.className = "spell-feedback wrong";
        fb.innerHTML = '✗ 正确应为 <b>' + esc(it.es) + '</b>'
          + (it.ipa ? ' <span class="sp-ipa">/' + esc(it.ipa) + '/</span>' : '');
      }
      if (it.af) saySeq([AUDIO + it.ae, AUDIO + it.af], null); else say(AUDIO + it.ae, null);
      foot.innerHTML = '<div class="study-prog">' + (study.i + 1) + ' / ' + study.total + '</div>'
        + '<button class="btn s-unknown" id="sUnknown">不认识</button>'
        + '<button class="btn primary s-known" id="sKnown">认识</button>';
      el("sKnown").onclick = function () { grade(true); renderStudy(); };
      el("sUnknown").onclick = function () { grade(false); renderStudy(); };
    }
    el("spellCheck").onclick = function (e) { e.stopPropagation(); check(); };
    input.onkeydown = function (e) { if (e.key === "Enter") check(); };
  }

  function grade(known) {
    var it = study.items[study.i];
    if (!it) return;
    srsUpdate(it.uid, known);
    if (known) study.known++; else study.unknown++;
    study.i++;
  }

  function renderStudyDone() {
    var body = el("studyBody"), foot = el("studyFoot");
    body.innerHTML = '<div class="study-done"><div class="sd-title">本轮完成 🎉</div>'
      + '<div class="sd-stat">共 ' + study.total + ' 张 · 认识 ' + study.known
      + ' · 待巩固 ' + study.unknown + '</div></div>';
    foot.innerHTML = '<button class="btn primary" id="sAgain">再来一轮</button>'
      + '<button class="btn" id="sClose2">退出</button>';
    el("sAgain").onclick = startStudy;
    el("sClose2").onclick = closeStudy;
  }
  function closeStudy() {
    study.active = false; study.cur = null;
    el("study").classList.add("hidden");
    document.body.classList.remove("study-on");
  }

  function exportProgress() {
    var data = { v: 1, ts: Date.now(),
      done: localStorage.getItem(LS_DONE) || "{}",
      srs: localStorage.getItem(LS_SRS) || "{}" };
    try {
      var blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = "italian-vocab-progress.json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    } catch (e) { alert("导出失败：" + e.message); }
  }
  function importProgress(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result);
        if (d.done) localStorage.setItem(LS_DONE, d.done);
        if (d.srs) localStorage.setItem(LS_SRS, d.srs);
        state.done = JSON.parse(localStorage.getItem(LS_DONE) || "{}");
        study.srs = JSON.parse(localStorage.getItem(LS_SRS) || "{}");
        renderToc(); render();
        alert("进度已导入（" + Object.keys(state.done).length + " 个小节 + 复习记录）");
      } catch (e) { alert("导入失败：文件格式不正确"); }
    };
    r.readAsText(file);
  }

  /* ---------- 初始化：学习模式 ---------- */
  function initStudy() {
    loadSRS();
    el("studyBtn").onclick = startStudy;
    el("studyClose").onclick = closeStudy;
    document.querySelectorAll(".stab").forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll(".stab").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active");
        startStudy();
      };
    });
    el("studyScope").onchange = startStudy;
    el("studyShuffle").onchange = startStudy;
    el("studyDue").onchange = startStudy;
  }

  window.__SV = { state: state, P: P, STR: STR, DATA: DATA, META: META, FLAT: FLAT, study: study };
})();
