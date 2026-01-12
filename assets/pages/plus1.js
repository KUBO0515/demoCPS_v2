/* assets/pages/plus1.js
   au +1 collection（CSV風5段ヘッダ）
   - 既定5商材はCSV固定列
   - 追加商材は「商品マスタ(products)」の +1表示(0/1) で列増減（販売数/付帯率）
   - 付帯率列のみトグルで表示ON/OFF（達成率は対象外）
   - ショップコード列 / スタッフ名列は非表示（CSVも非表示）
   - 店舗名はsticky（横スクロールでも見える）
   - 表下部にグループ別合計（固定：グループ名順 / ツールバーのソートは反映しない）
*/
(function () {
  "use strict";

  const { esc, mulberry32 } = window.Utils;
  const { LS, loadJSON, saveJSON } = window.Storage;
  const { notice } = window.UI;

  const LS_PLUS1_SHOW_ATTACH = "posdemo.plus1.showAttachRateCols";

  // CSV既定（固定）5商材
  const BUILTIN_PRODUCTS = [
    { baseKey: "norton", label: "ノートン" },
    { baseKey: "smart_watch", label: "Smart watch" },
    { baseKey: "smart_tv", label: "Smart TV" },
    { baseKey: "smart_ring", label: "Smart Ring" },
    { baseKey: "smart_bathmat", label: "スマートバスマット" },
  ];

  // ---------------------------
  // helpers
  // ---------------------------
  const escBR = (s) => esc(String(s ?? "")).replace(/\n/g, "<br>");

  // 32-bit FNV-1a
  function fnv1a32(str) {
    let h = 0x811c9dc5;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function yen(n) {
    const v = Math.round(Number(n) || 0);
    return (isFinite(v) ? v : 0).toLocaleString("ja-JP"); // ※通貨記号なし
  }
  function int(n) {
    const v = Math.round(Number(n) || 0);
    return String(isFinite(v) ? v : 0);
  }
  function pct(n) {
    const v = Math.round(Number(n) || 0);
    return String(isFinite(v) ? v : 0) + "%";
  }
  function pct1(n) {
    const v = Number(n);
    if (!isFinite(v)) return "0%";
    return (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, "") + "%";
  }

  const safeCode = (code) =>
    String(code ?? "")
      .trim()
      .replace(/[^A-Za-z0-9_]/g, "_");

  // 店舗名：略称優先（未登録は stores.store_name、さらにau Style / UQスポットを落として短縮）
  function storeDisplayName(masters, store_code) {
    const code = String(store_code || "").trim();
    const a = (masters.store_alias || []).find(
      (x) => String(x.store_code || "").trim() === code
    );
    const shortName = String(a?.store_short_name || "").trim();
    if (shortName) return shortName;

    const st = (masters.stores || []).find(
      (s) => String(s.store_code || "").trim() === code
    );
    const full = String(st?.store_name || code).trim();
    const t = full
      .replace(/^au\s*Style\s*/i, "")
      .replace(/^UQ\s*スポット\s*/i, "")
      .trim();
    return t || full || code;
  }

  // 商品マスタから「+1表示=1/true」だけを抽出（CSV既定5商材は除外）
  function getExtraProducts(masters) {
    const products = masters?.products || [];

    const reserved = new Set(
      BUILTIN_PRODUCTS.flatMap((p) => {
        const a = String(p.baseKey).toLowerCase();
        const b = String(p.label).toLowerCase();
        return [a, b];
      })
    );

    const picked = products
      .map((p) => ({
        product_code: String(p?.product_code ?? p?.["商品コード"] ?? "").trim(),
        product_name: String(p?.product_name ?? p?.["商品名"] ?? "").trim(),
        plus1_show: String(
          p?.plus1_show ?? p?.["+1表示"] ?? p?.["＋1表示"] ?? ""
        ).trim(),
      }))
      .filter((p) => p.product_code || p.product_name)
      .filter((p) => {
        const v = p.plus1_show.toLowerCase();
        return v === "1" || v === "true";
      })
      .filter((p) => {
        const c = String(p.product_code || "").toLowerCase();
        const n = String(p.product_name || "").toLowerCase();
        if (reserved.has(c) || reserved.has(n)) return false;
        return true;
      });

    picked.sort(
      (a, b) =>
        a.product_code.localeCompare(b.product_code, "ja") ||
        a.product_name.localeCompare(b.product_name, "ja")
    );

    const used = new Map();
    return picked.map((p) => {
      const base = safeCode(p.product_code || p.product_name || "X") || "X";
      const n = (used.get(base) || 0) + 1;
      used.set(base, n);
      const code = n === 1 ? base : `${base}_${n}`;
      return {
        ...p,
        _safe: code,
        _label: p.product_name || p.product_code || code,
      };
    });
  }

  // ---------------------------
  // Columns: 固定 +（既定5商材）+（追加商材）+ 総数
  // ※「ショップコード」「スタッフ名」は非表示（要件）
  // ---------------------------
  const PRE_KEYS = [
    "row_no",
    "store_name",

    "sales_target_amt",
    "sales_amt",
    "sales_achv_rate",

    "gp_target_amt",
    "gp_amt",
    "gp_achv_rate",

    "souhan_unit_price",
    "souhan_attach_rate",
  ];

  const TOTAL_KEYS = ["sp_souhan", "onecolle_qty"];

  function buildCols(extraProducts) {
    const cols = [];
    let idx = 0;

    for (const key of PRE_KEYS) {
      cols.push({ idx: idx++, key });
    }

    for (const p of BUILTIN_PRODUCTS) {
      cols.push({
        idx: idx++,
        key: `${p.baseKey}_qty`,
        meta: { label: p.label, kind: "qty" },
      });
      cols.push({
        idx: idx++,
        key: `${p.baseKey}_attach_rate`,
        meta: { label: p.label, kind: "rate" },
      });
    }

    for (const p of extraProducts) {
      cols.push({
        idx: idx++,
        key: `p_${p._safe}_qty`,
        meta: { label: p._label, kind: "qty" },
      });
      cols.push({
        idx: idx++,
        key: `p_${p._safe}_attach_rate`,
        meta: { label: p._label, kind: "rate" },
      });
    }

    for (const key of TOTAL_KEYS) {
      cols.push({ idx: idx++, key });
    }

    return cols;
  }

  function computeAttachRateIdxs(cols) {
    return cols
      .filter(
        (c) => c.key === "souhan_attach_rate" || c.key.endsWith("_attach_rate")
      )
      .map((c) => c.idx);
  }

  // ---------------------------
  // 5段ヘッダ（CSV風）
  // ---------------------------
  function buildHeaderRows(cols, extraProducts) {
    const C = cols.length;
    const idxOf = (key) => {
      const f = cols.find((c) => c.key === key);
      return f ? f.idx : -1;
    };

    const iStore = idxOf("store_name");
    const iMoney = idxOf("sales_target_amt"); // 金額帯の起点
    const iProd = idxOf(`${BUILTIN_PRODUCTS[0].baseKey}_qty`); // 強化商材起点
    const iTotal = idxOf("sp_souhan"); // 総数起点

    const h0 = Array(C).fill("");
    if (iStore >= 0) h0[iStore] = "au +1 collection";
    if (iMoney >= 0) h0[iMoney] = "金額は全て税抜";

    const h1 = Array(C).fill("");

    const h2 = Array(C).fill("");
    if (iStore >= 0) h2[iStore] = "au＋１collection";
    if (iProd >= 0) h2[iProd] = "強化商材";
    if (iTotal >= 0) h2[iTotal] = "総数";

    const h3 = Array(C).fill("");
    // 強化商材内の商材名（2列ペアの先頭に置く）
    let prodStart = iProd;
    for (const b of BUILTIN_PRODUCTS) {
      if (prodStart >= 0) h3[prodStart] = b.label;
      prodStart += 2;
    }
    for (const p of extraProducts) {
      if (prodStart >= 0) h3[prodStart] = p._label;
      prodStart += 2;
    }
    if (iTotal >= 0) {
      h3[iTotal] = "SP総販";
      h3[iTotal + 1] = "ワンコレ販売個数";
    }

    const h4 = Array(C).fill("");
    if (iStore >= 0) h4[iStore] = "ショップ名";
    h4[idxOf("sales_target_amt")] = "販売目標金額";
    h4[idxOf("sales_amt")] = "販売金額";
    h4[idxOf("sales_achv_rate")] = "販売目標達成率";
    h4[idxOf("gp_target_amt")] = "粗利目標金額";
    h4[idxOf("gp_amt")] = "粗利金額";
    h4[idxOf("gp_achv_rate")] = "粗利目標達成率";
    h4[idxOf("souhan_unit_price")] = "総販単価";
    h4[idxOf("souhan_attach_rate")] = "総販付帯率";

    // 強化商材の葉（販売数/付帯率）
    if (iProd >= 0) {
      const pairs = BUILTIN_PRODUCTS.length + extraProducts.length;
      let leafStart = iProd;
      for (let i = 0; i < pairs; i++) {
        h4[leafStart] = "販売数";
        h4[leafStart + 1] = "付帯率";
        leafStart += 2;
      }
    }

    // totals の葉は空（CSV風）
    if (iTotal >= 0) {
      h4[iTotal] = "";
      h4[iTotal + 1] = "";
    }

    return [h0, h1, h2, h3, h4];
  }

  // ---------------------------
  // thead renderer（空セルは結合扱い）
  // + ヘッダセルにクラス付与（色が消えないように）
  // ---------------------------
  function thClassFor(r, label, colIdx, meta) {
    const t = String(label || "").trim();

    // row0: タイトル帯
    if (r === 0) return "p1-h-top";

    // row2: 「強化商材」「総数」など帯
    if (r === 2) {
      if (t === "強化商材") return "p1-h-strong";
      if (t === "総数") return "p1-h-total";
      return "p1-h-top";
    }

    // row3: 商材名 / 総数の列名
    if (r === 3) {
      if (t === "SP総販" || t === "ワンコレ販売個数") return "p1-h-total";
      if (t) return "p1-h-prod";
      return "p1-h-prod";
    }

    // row4: 葉（販売数/付帯率 など）
    if (r === 4) {
      if (t === "販売数" || t === "付帯率") return "p1-h-leaf";
      if (t) return "p1-h-leaf";
      return "p1-h-leaf";
    }

    // その他
    return "";
  }

  function buildThead(headerRows, visibleIdxs) {
    const R = headerRows.length;
    const C = headerRows[0].length;
    const visible = new Set(visibleIdxs);

    const skip = Array.from({ length: R }, () => Array(C).fill(false));

    let out = "<thead>";
    for (let r = 0; r < R; r++) {
      const tr = [];
      let c = 0;

      while (c < C) {
        if (!visible.has(c) || skip[r][c]) {
          c++;
          continue;
        }

        const label = String(headerRows[r][c] ?? "");

        // 右方向：次の「非空」まで（可視列だけで計算）
        let end = c;
        for (let cc = c + 1; cc < C; cc++) {
          if (!visible.has(cc)) continue;
          if (String(headerRows[r][cc] ?? "") !== "") break;
          end = cc;
        }

        const cols = [];
        for (let cc = c; cc <= end; cc++) {
          if (visible.has(cc) && !skip[r][cc]) cols.push(cc);
        }
        const colspan = cols.length;
        if (colspan === 0) {
          c = end + 1;
          continue;
        }

        // 下方向：labelが非空の時のみ、下が空なら rowspan を伸ばす
        let rowspan = 1;
        if (label.trim() !== "") {
          let rr = r + 1;
          while (rr < R) {
            const ok = cols.every(
              (col) =>
                String(headerRows[rr][col] ?? "") === "" && !skip[rr][col]
            );
            if (!ok) break;
            rowspan++;
            rr++;
          }
        }

        if (rowspan > 1) {
          for (let rr = r + 1; rr < r + rowspan; rr++) {
            for (const col of cols) skip[rr][col] = true;
          }
        }

        const attrs = [];
        if (colspan > 1) attrs.push(`colspan="${colspan}"`);
        if (rowspan > 1) attrs.push(`rowspan="${rowspan}"`);

        const cls = thClassFor(r, label, c);
        if (cls) attrs.push(`class="${cls}"`);

        const text = label.trim() ? escBR(label) : "&nbsp;";
        tr.push(`<th ${attrs.join(" ")}>${text}</th>`);

        c = end + 1;
      }

      if (tr.length) out += `<tr>${tr.join("")}</tr>`;
    }

    out += "</thead>";
    return out;
  }

  // ---------------------------
  // Filter stores（配列対応：空配列=全件）
  // ---------------------------
  function inOrAll(arr, v) {
    const a = Array.isArray(arr) ? arr : [];
    if (a.length === 0) return true;
    return a.map((x) => String(x ?? "")).includes(String(v ?? ""));
  }

  function filterStores(masters, f) {
    const stores = masters?.stores || [];
    const kw = String(f?.keyword ?? "")
      .trim()
      .toLowerCase();

    return stores
      .filter((s) => {
        const g = String(s.group ?? "").trim();
        const l = String(s.leader_emp_id ?? "").trim();
        const c = String(s.store_code ?? "").trim();
        const t = String(s.store_type ?? "").trim();

        if (!inOrAll(f.group, g)) return false;
        if (!inOrAll(f.leader_emp_id, l)) return false;
        if (!inOrAll(f.store_code, c)) return false;
        if (!inOrAll(f.store_type, t)) return false;

        if (kw) {
          const disp = storeDisplayName(masters, c).toLowerCase();
          const full = String(s.store_name || "").toLowerCase();
          const blob = [c, disp, full, g, l, t].join(" ").toLowerCase();
          if (!blob.includes(kw)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        String(a.store_code || "").localeCompare(
          String(b.store_code || ""),
          "ja"
        )
      );
  }

  // ---------------------------
  // Data generation（stable by store + period）
  // ---------------------------
  function buildRows(masters, stores, extraProducts, f) {
    const rows = [];
    const periodKey = `${String(f.start || "")}|${String(f.end || "")}`;

    for (let i = 0; i < stores.length; i++) {
      const s = stores[i];
      const storeCode = String(s.store_code || "").trim();
      const seed = fnv1a32(`${storeCode}|${periodKey}|plus1`);
      const rnd = mulberry32(seed);

      const sp = Math.max(1, Math.floor(rnd() * 140) + 40); // SP総販（40〜179）
      const unitPrice = Math.floor((rnd() * 0.8 + 0.25) * 80000); // 2万〜8万くらい
      const sales = sp * unitPrice;
      const salesTarget = Math.max(1, Math.round(sales * (rnd() * 0.5 + 0.85)));
      const salesRate = (sales / salesTarget) * 100;

      const margin = rnd() * 0.18 + 0.1; // 10%〜28%
      const gp = Math.round(sales * margin);
      const gpTarget = Math.max(1, Math.round(gp * (rnd() * 0.5 + 0.85)));
      const gpRate = (gp / gpTarget) * 100;

      const base = {
        row_no: String(i + 1),
        store_name: storeDisplayName(masters, storeCode),
        group: String(s.group || "").trim(),

        sales_target_amt: yen(salesTarget),
        sales_amt: yen(sales),
        sales_achv_rate: pct1(salesRate),

        gp_target_amt: yen(gpTarget),
        gp_amt: yen(gp),
        gp_achv_rate: pct1(gpRate),

        souhan_unit_price: yen(Math.round(sales / Math.max(1, sp))),
        souhan_attach_rate: "0%", // 後でonecolleから計算
      };

      let onecolle = 0;

      // builtin
      for (const p of BUILTIN_PRODUCTS) {
        const rr = mulberry32(
          fnv1a32(`${storeCode}|${periodKey}|plus1|builtin|${p.baseKey}`)
        );
        const qtyMax = Math.max(1, Math.floor(sp * 0.75));
        const qty = Math.floor(rr() * qtyMax);
        const rate = Math.min(120, Math.round((qty / sp) * 100));
        base[`${p.baseKey}_qty`] = int(qty);
        base[`${p.baseKey}_attach_rate`] = pct(rate);
        onecolle += qty;
      }

      // extra
      for (const p of extraProducts) {
        const rr = mulberry32(
          fnv1a32(`${storeCode}|${periodKey}|plus1|extra|${p._safe}`)
        );
        const qtyMax = Math.max(1, Math.floor(sp * 0.7));
        const qty = Math.floor(rr() * qtyMax);
        const rate = Math.min(120, Math.round((qty / sp) * 100));
        base[`p_${p._safe}_qty`] = int(qty);
        base[`p_${p._safe}_attach_rate`] = pct(rate);
        onecolle += qty;
      }

      base.sp_souhan = int(sp);
      base.onecolle_qty = int(onecolle);
      base.souhan_attach_rate = pct(
        Math.min(200, Math.round((onecolle / sp) * 100))
      );

      rows.push(base);
    }

    return rows;
  }

  function getShowAttach() {
    return !!loadJSON(LS_PLUS1_SHOW_ATTACH, true);
  }
  function setShowAttach(on) {
    saveJSON(LS_PLUS1_SHOW_ATTACH, !!on);
  }

  // ---------------------------
  // Group summary（固定：グループ名順）
  // ---------------------------
  function numFromYenString(s) {
    const n = Number(String(s ?? "").replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  function numFromPctString(s) {
    const n = Number(String(s ?? "").replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  function buildGroupSummary(rows, extraProducts) {
    const gmap = new Map();

    const ensure = (g) => {
      if (!gmap.has(g)) {
        gmap.set(g, {
          group: g,
          storeCount: 0,

          sales_target_amt: 0,
          sales_amt: 0,

          gp_target_amt: 0,
          gp_amt: 0,

          sp_souhan: 0,
          onecolle_qty: 0,

          // 商品別 qty 集計（rateは後で計算）
          prodQty: Object.create(null),
        });
      }
      return gmap.get(g);
    };

    const allProducts = [
      ...BUILTIN_PRODUCTS.map((p) => ({
        key: p.baseKey,
        label: p.label,
        isExtra: false,
      })),
      ...extraProducts.map((p) => ({
        key: `p_${p._safe}`,
        label: p._label,
        isExtra: true,
      })),
    ];

    for (const r of rows) {
      const g = String(r.group || "（未設定）");
      const agg = ensure(g);
      agg.storeCount += 1;

      agg.sales_target_amt += numFromYenString(r.sales_target_amt);
      agg.sales_amt += numFromYenString(r.sales_amt);

      agg.gp_target_amt += numFromYenString(r.gp_target_amt);
      agg.gp_amt += numFromYenString(r.gp_amt);

      agg.sp_souhan += Number(r.sp_souhan || 0);
      agg.onecolle_qty += Number(r.onecolle_qty || 0);

      for (const p of allProducts) {
        const qKey = `${p.key}_qty`;
        const q = Number(r[qKey] || 0);
        agg.prodQty[qKey] = (agg.prodQty[qKey] || 0) + q;
      }
    }

    const out = Array.from(gmap.values())
      .sort((a, b) => String(a.group).localeCompare(String(b.group), "ja"))
      .map((agg) => {
        const salesRate = agg.sales_target_amt
          ? (agg.sales_amt / agg.sales_target_amt) * 100
          : 0;
        const gpRate = agg.gp_target_amt
          ? (agg.gp_amt / agg.gp_target_amt) * 100
          : 0;

        const row = {
          group: agg.group,
          storeCount: agg.storeCount,

          sales_target_amt: yen(agg.sales_target_amt),
          sales_amt: yen(agg.sales_amt),
          sales_achv_rate: pct1(salesRate),

          gp_target_amt: yen(agg.gp_target_amt),
          gp_amt: yen(agg.gp_amt),
          gp_achv_rate: pct1(gpRate),

          souhan_unit_price: yen(
            agg.sp_souhan ? agg.sales_amt / agg.sp_souhan : 0
          ),
          souhan_attach_rate: pct(
            agg.sp_souhan
              ? Math.round((agg.onecolle_qty / agg.sp_souhan) * 100)
              : 0
          ),

          sp_souhan: int(agg.sp_souhan),
          onecolle_qty: int(agg.onecolle_qty),
        };

        // 商品別
        const denom = Math.max(1, agg.sp_souhan);
        for (const k in agg.prodQty) {
          row[k] = int(agg.prodQty[k]);
          row[k.replace(/_qty$/, "_attach_rate")] = pct(
            Math.round((agg.prodQty[k] / denom) * 100)
          );
        }

        return row;
      });

    return out;
  }

  function render() {
    const state = window.App.getState();
    const f = state.filters;

    const masters = loadJSON(LS.masters, {});
    const stores = filterStores(masters, f);

    const extraProducts = getExtraProducts(masters);
    const cols = buildCols(extraProducts);
    const attachIdxs = new Set(computeAttachRateIdxs(cols));

    const showAttach = getShowAttach();
    const visibleIdxs = cols
      .map((c) => c.idx)
      .filter((idx) => (showAttach ? true : !attachIdxs.has(idx)));

    const headerRows = buildHeaderRows(cols, extraProducts);
    const thead = buildThead(headerRows, visibleIdxs);

    const visibleCols = cols.filter((c) => visibleIdxs.includes(c.idx));

    const rows = buildRows(masters, stores, extraProducts, f);

    const tbody = rows.length
      ? rows
          .map((r) => {
            const tds = visibleCols
              .map((c) => {
                const v = r[c.key] ?? "";
                const isStore = c.key === "store_name";
                const isNum = !isStore;
                const cls = [
                  isNum ? "num" : "",
                  isStore ? "sticky-col" : "",
                  c.key === "sp_souhan" || c.key === "onecolle_qty"
                    ? "p1-total-col"
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return `<td class="${cls}">${esc(String(v))}</td>`;
              })
              .join("");
            return `<tr>${tds}</tr>`;
          })
          .join("")
      : `<tr><td colspan="${visibleCols.length}" class="muted">データがありません（フィルタ条件をご確認ください）</td></tr>`;

    const foot = extraProducts.length
      ? `商品マスタ（+1表示=1）: <b>${extraProducts.length}</b>件を追加表示中`
      : `商品マスタで「+1表示=1」を設定すると、強化商材列が追加されます`;

    // グループ別合計（固定）
    const gRows = buildGroupSummary(rows, extraProducts);

    const gHeaderRows = buildHeaderRows(cols, extraProducts);
    // グループ別は先頭が「グループ / 店舗数」に変わるので、簡易に別ヘッダ（3段）で出す
    const gThead = (function () {
      // 先頭2列 + 残りは main と同じ visibleCols を使う（store_name は出さない）
      const gCols = [
        { key: "group", label: "グループ" },
        { key: "storeCount", label: "店舗数" },
        ...visibleCols.filter(
          (c) => c.key !== "row_no" && c.key !== "store_name"
        ),
      ];

      // 1段目：au +1 collection / 強化商材 / 総数（ざっくり）
      const prodStartIdx = gCols.findIndex(
        (c) =>
          String(c.key).includes("_qty") && !String(c.key).startsWith("p1_")
      );
      const totalStartIdx = gCols.findIndex((c) => c.key === "sp_souhan");
      const hasProd = prodStartIdx >= 0;
      const hasTotal = totalStartIdx >= 0;

      const cells1 = [];
      // 左2
      cells1.push(`<th rowspan="3">グループ</th>`);
      cells1.push(`<th rowspan="3">店舗数</th>`);

      // 以降：大枠3ブロック
      const restCount = gCols.length - 2;
      const prodBlock = hasProd
        ? restCount - (hasTotal ? 2 : 0)
        : restCount - (hasTotal ? 2 : 0);
      // 金額帯＋強化商材はまとめて「au +1 collection」
      const colA = Math.max(1, restCount - (hasTotal ? 2 : 0));
      cells1.push(
        `<th colspan="${colA}" class="p1-h-top">au +1 collection</th>`
      );
      if (hasTotal) {
        cells1.push(`<th colspan="2" class="p1-h-total">総数</th>`);
      }

      // 2段目：商材帯（強化商材）だけラベル
      const cells2 = [];
      const nonTotalCols = restCount - (hasTotal ? 2 : 0);
      cells2.push(
        `<th colspan="${nonTotalCols}" class="p1-h-strong">強化商材</th>`
      );
      if (hasTotal) {
        cells2.push(`<th class="p1-h-total">SP総販</th>`);
        cells2.push(`<th class="p1-h-total">ワンコレ販売個数</th>`);
      }

      // 3段目：葉（販売数/付帯率など）
      const cells3 = [];
      for (const c of gCols.slice(2)) {
        let txt = "";
        if (String(c.key).endsWith("_qty")) txt = "販売数";
        else if (String(c.key).endsWith("_attach_rate")) txt = "付帯率";
        else if (c.key === "souhan_attach_rate") txt = "総販付帯率";
        else if (c.key === "souhan_unit_price") txt = "総販単価";
        else if (c.key === "sales_target_amt") txt = "販売目標金額";
        else if (c.key === "sales_amt") txt = "販売金額";
        else if (c.key === "sales_achv_rate") txt = "販売目標達成率";
        else if (c.key === "gp_target_amt") txt = "粗利目標金額";
        else if (c.key === "gp_amt") txt = "粗利金額";
        else if (c.key === "gp_achv_rate") txt = "粗利目標達成率";
        else if (c.key === "sp_souhan") txt = "";
        else if (c.key === "onecolle_qty") txt = "";
        else txt = c.label || "";

        const cls =
          txt === "販売数" || txt === "付帯率" ? "p1-h-leaf" : "p1-h-leaf";
        cells3.push(`<th class="${cls}">${txt ? esc(txt) : "&nbsp;"}</th>`);
      }

      return `
        <thead>
          <tr>${cells1.join("")}</tr>
          <tr>${cells2.join("")}</tr>
          <tr>${cells3.join("")}</tr>
        </thead>
      `;
    })();

    const gTbody = (function () {
      if (!gRows.length) {
        return `<tbody><tr><td colspan="999" class="muted">グループ集計がありません</td></tr></tbody>`;
      }

      // g表示列：group/storeCount + visibleCols（row_no/store_name除外）
      const gCols = [
        { key: "group" },
        { key: "storeCount" },
        ...visibleCols.filter(
          (c) => c.key !== "row_no" && c.key !== "store_name"
        ),
      ];

      const attachColKeys = new Set(
        gCols
          .filter(
            (c) =>
              String(c.key).endsWith("_attach_rate") ||
              c.key === "souhan_attach_rate"
          )
          .map((c) => c.key)
      );

      const isVisible = (key) => {
        if (showAttach) return true;
        return !attachColKeys.has(key);
      };

      const rowsHtml = gRows
        .map((r) => {
          const tds = [];
          for (const c of gCols) {
            if (!isVisible(c.key)) continue;

            const v = r[c.key] ?? "";
            const isNum = !(c.key === "group");
            const cls = [
              isNum ? "num" : "",
              c.key === "sp_souhan" || c.key === "onecolle_qty"
                ? "p1-total-col"
                : "",
            ]
              .filter(Boolean)
              .join(" ");
            tds.push(`<td class="${cls}">${esc(String(v))}</td>`);
          }
          return `<tr>${tds.join("")}</tr>`;
        })
        .join("");

      return `<tbody>${rowsHtml}</tbody>`;
    })();

    const html = `
      ${notice("+1達成率（モック）", [
        "CSV風ヘッダ5段を維持（見出しはスクショに寄せる：濃紺帯＋強化商材＋総数）",
        "商品マスタ(products) の +1表示(0/1) により、強化商材（販売数/付帯率）列を増減",
        "付帯率列のみトグルで表示ON/OFF（達成率は対象外）",
        "ショップコード列・スタッフ名列は表示しない（要件）／店舗名はsticky固定",
        "表下部にグループ別合計を表示（ツールバーの並び替えは反映しない）",
      ])}

      <div class="tableWrap">
        <div class="thead">
          <div>
            <div class="tTitle">au +1 collection</div>
            <div class="muted small">期間: ${esc(f.start)} ～ ${esc(
      f.end
    )} / 対象店舗: <b>${stores.length}</b>件 / ${foot}</div>
          </div>
          <div class="tTools">
            <label class="check" style="margin:0;">
              <input type="checkbox" id="p1ShowAttach" ${
                showAttach ? "checked" : ""
              }>
              <span>付帯率を表示</span>
            </label>
            <button class="btn ghost" data-csv="tblPlus1">CSV</button>
          </div>
        </div>

        <div class="scrollX">
          <table id="tblPlus1" class="p1-table">
            ${thead}
            <tbody>${tbody}</tbody>
          </table>
        </div>
      </div>

      <div class="tableWrap groupSummary" style="margin-top:12px;">
        <div class="thead">
          <div>
            <div class="tTitle">グループ別合計（固定）</div>
            <div class="muted small">※この集計ブロックは、ツールバーの並び替えは反映しません（グループ名順）</div>
          </div>
          <div class="tTools">
            <button class="btn ghost" data-csv="tblPlus1Group">CSV</button>
          </div>
        </div>

        <div class="scrollX">
          <table id="tblPlus1Group" class="p1-table">
            ${gThead}
            ${gTbody}
          </table>
        </div>
      </div>
    `;

    const onMount = () => {
      document
        .getElementById("p1ShowAttach")
        ?.addEventListener("change", (e) => {
          setShowAttach(!!e.target.checked);
          window.App.render();
        });
    };

    return { html, onMount };
  }

  window.Pages = window.Pages || {};
  window.Pages.plus1 = { render };
})();
