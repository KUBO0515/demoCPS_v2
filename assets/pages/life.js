(function () {
  const { esc, mulberry32 } = window.Utils;
  const { LS, loadJSON, saveJSON } = window.Storage;
  const { notice } = window.UI;

  const LS_LIFE_SHOW_ATTACH = "posdemo.life.show_attach";

  const AU_CATS = [
    { key: "silver", label: "シルバー" },
    { key: "gold", label: "ゴールド" },
    { key: "rankup", label: "ランクアップ" },
    { key: "family", label: "家族カード" },
    { key: "jibun", label: "じぶん銀行" },
    { key: "denki", label: "でんき" },
    { key: "gas", label: "ガス" },
    { key: "jitensya", label: "自転車" },
    { key: "wannyann", label: "わんにゃん" },
    { key: "ouchi", label: "おうち安心" },
    { key: "seibo", label: "生保トス" },
    { key: "shopsup_shot", label: "店サポ(ショット)" },
    { key: "shopsup_fixed", label: "店サポ(定額)" },
  ];

  function hashStr(s) {
    const str = String(s || "");
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function storeDisplayName(store_code, masters) {
    const code = String(store_code || "").trim();
    const alias = (masters.store_alias || []).find(
      (a) => String(a.store_code || "").trim() === code
    );
    const shortName = alias && String(alias.store_short_name || "").trim();
    if (shortName) return shortName;

    const st = (masters.stores || []).find(
      (s) => String(s.store_code || "").trim() === code
    );
    const full = st ? String(st.store_name || code) : code;

    return (
      full
        .replace(/^au\s*Style\s*/i, "")
        .replace(/^UQ\s*スポット\s*/i, "")
        .trim() ||
      full ||
      code
    );
  }

  function inOrAll(arr, v) {
    const a = Array.isArray(arr) ? arr : [];
    if (a.length === 0) return true;
    return a.map((x) => String(x ?? "")).includes(String(v ?? ""));
  }

  function filterStores(masters, f) {
    const stores = masters.stores || [];
    const kw = String(f.keyword || "")
      .trim()
      .toLowerCase();

    return stores
      .filter((s) => {
        const group = String(s.group || "").trim();
        const leaderId = String(s.leader_emp_id || "").trim();
        const code = String(s.store_code || "").trim();
        const type = String(s.store_type || "").trim();

        if (!inOrAll(f.group, group)) return false;
        if (!inOrAll(f.leader_emp_id, leaderId)) return false;
        if (!inOrAll(f.store_code, code)) return false;
        if (!inOrAll(f.store_type, type)) return false;

        if (kw) {
          const disp = storeDisplayName(code, masters);
          const full = String(s.store_name || "");
          const hit =
            code.toLowerCase().includes(kw) ||
            disp.toLowerCase().includes(kw) ||
            full.toLowerCase().includes(kw) ||
            group.toLowerCase().includes(kw) ||
            leaderId.toLowerCase().includes(kw) ||
            String(s.leader || "")
              .toLowerCase()
              .includes(kw) ||
            type.toLowerCase().includes(kw);
          if (!hit) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          String(a.group || "").localeCompare(String(b.group || ""), "ja") ||
          String(a.leader_emp_id || "").localeCompare(
            String(b.leader_emp_id || ""),
            "ja"
          ) ||
          String(a.store_name || "").localeCompare(
            String(b.store_name || ""),
            "ja"
          ) ||
          String(a.store_code || "").localeCompare(
            String(b.store_code || ""),
            "ja"
          )
      );
  }

  function buildRowsDummy(masters, stores, f) {
    const rows = [];
    const periodKey = `${String(f.start || "")}|${String(f.end || "")}`;

    for (let i = 0; i < stores.length; i++) {
      const s = stores[i];
      const code = String(s.store_code || "").trim();
      const baseSeed = (hashStr(`${code}|${periodKey}|life_aupay`) + 101) >>> 0;

      const row = {
        no: i + 1,
        store_code: code,
        store_name: storeDisplayName(code, masters),
        group: String(s.group || "").trim(),
      };

      for (let c = 0; c < AU_CATS.length; c++) {
        const cat = AU_CATS[c];
        const rnd = mulberry32((baseSeed + c * 997) >>> 0);
        row[`${cat.key}_qty`] = Math.floor(rnd() * 18);
      }

      const denom = Math.max(
        1,
        AU_CATS.reduce(
          (sum, cat) => sum + Number(row[`${cat.key}_qty`] || 0),
          0
        )
      );
      for (const cat of AU_CATS) {
        const qty = Number(row[`${cat.key}_qty`] || 0);
        row[`${cat.key}_rate`] = Math.round((qty / denom) * 100 * 10) / 10;
      }

      rows.push(row);
    }
    return rows;
  }

  function buildRowsFromPerf(masters, stores, f) {
    const Perf = window.Storage?.Perf;
    if (!Perf || typeof Perf.buildAgg !== "function") return null;

    const perf = Perf.buildAgg(masters, f);
    const rows = [];

    for (let i = 0; i < stores.length; i++) {
      const s = stores[i];
      const code = String(s.store_code || "").trim();
      const agg = perf?.storeAgg?.[code];

      if (!agg || !agg.life) {
        rows.push(
          ...buildRowsDummy(masters, [s], f).map((r) => ({ ...r, no: i + 1 }))
        );
        continue;
      }

      const row = {
        no: i + 1,
        store_code: code,
        store_name: storeDisplayName(code, masters),
        group: String(s.group || "").trim(),
      };

      for (const cat of AU_CATS) {
        row[`${cat.key}_qty`] = Math.round(
          Number(agg.life?.cat_qty?.[cat.key] ?? 0)
        );
      }

      const denom = Math.max(
        1,
        AU_CATS.reduce(
          (sum, cat) => sum + Number(row[`${cat.key}_qty`] || 0),
          0
        )
      );
      for (const cat of AU_CATS) {
        const q = Number(row[`${cat.key}_qty`] || 0);
        const rateRaw =
          agg.life?.cat_rate && agg.life.cat_rate[cat.key] != null
            ? Number(agg.life.cat_rate[cat.key])
            : (q / denom) * 100;
        row[`${cat.key}_rate`] = Math.round(rateRaw * 10) / 10;
      }

      rows.push(row);
    }

    return rows;
  }

  function buildRows(masters, stores, f) {
    return (
      buildRowsFromPerf(masters, stores, f) ||
      buildRowsDummy(masters, stores, f)
    );
  }

  function addTo(obj, key, v) {
    obj[key] = (obj[key] || 0) + (Number(v) || 0);
  }

  function buildGroupSummary(rows) {
    const gmap = new Map();

    for (const r of rows) {
      const g = String(r.group || "（未設定）");
      if (!gmap.has(g)) gmap.set(g, { group: g, storeCount: 0 });
      const agg = gmap.get(g);
      agg.storeCount += 1;

      for (const cat of AU_CATS) {
        addTo(agg, `${cat.key}_qty`, r[`${cat.key}_qty`]);
      }
    }

    for (const agg of gmap.values()) {
      const denom = Math.max(
        1,
        AU_CATS.reduce(
          (sum, cat) => sum + Number(agg[`${cat.key}_qty`] || 0),
          0
        )
      );
      for (const cat of AU_CATS) {
        const q = Number(agg[`${cat.key}_qty`] || 0);
        agg[`${cat.key}_rate`] = Math.round((q / denom) * 100 * 10) / 10;
      }
    }

    return Array.from(gmap.values()).sort((a, b) =>
      String(a.group).localeCompare(String(b.group), "ja")
    );
  }

  function render() {
    const state = window.App.getState();
    const masters = loadJSON(LS.masters, {});
    const f = state.filters;

    const showAttach = !!loadJSON(LS_LIFE_SHOW_ATTACH, true);

    const storesFiltered = filterStores(masters, f);
    const rows = buildRows(masters, storesFiltered, f);

    const auSpan = AU_CATS.length * (showAttach ? 2 : 1);

    const thead = `
      <thead>
        <tr>
          <th rowspan="3"> </th>
          <th rowspan="3" class="sticky-col">店舗名</th>
          <th colspan="${auSpan}" class="life-h-aupay">auPAY</th>
        </tr>
        <tr>
          ${AU_CATS.map(
            (cat) => `
            <th colspan="${showAttach ? 2 : 1}" class="life-h-cat">${esc(
              cat.label
            )}</th>
          `
          ).join("")}
        </tr>
        <tr>
          ${AU_CATS.map(
            () => `
            <th class="life-h-sub">${esc("販売数")}</th>
            ${showAttach ? `<th class="life-h-sub">${esc("付帯率")}</th>` : ``}
          `
          ).join("")}
        </tr>
      </thead>
    `;

    const tbody = `
      <tbody>
        ${
          rows.length
            ? rows
                .map((r) => {
                  const tds = [];
                  tds.push(`<td class="num">${esc(r.no)}</td>`);
                  tds.push(`<td class="sticky-col">${esc(r.store_name)}</td>`);

                  for (const cat of AU_CATS) {
                    const q = r[`${cat.key}_qty`] ?? 0;
                    const rate = r[`${cat.key}_rate`] ?? 0;

                    tds.push(`<td class="num">${esc(q)}</td>`);
                    if (showAttach) {
                      tds.push(`<td class="num">${esc(rate)}%</td>`);
                    }
                  }

                  return `<tr>${tds.join("")}</tr>`;
                })
                .join("")
            : `<tr><td colspan="${
                2 + 1 + auSpan
              }" class="muted">データがありません（フィルタ条件を確認）</td></tr>`
        }
      </tbody>
    `;

    const gRows = buildGroupSummary(rows);
    const gThead = `
      <thead>
        <tr>
          <th rowspan="3">グループ</th>
          <th rowspan="3">店舗数</th>
          <th colspan="${auSpan}" class="life-h-aupay">auPAY</th>
        </tr>
        <tr>
          ${AU_CATS.map(
            (cat) => `
            <th colspan="${showAttach ? 2 : 1}" class="life-h-cat">${esc(
              cat.label
            )}</th>
          `
          ).join("")}
        </tr>
        <tr>
          ${AU_CATS.map(
            () => `
            <th class="life-h-sub">${esc("販売数")}</th>
            ${showAttach ? `<th class="life-h-sub">${esc("付帯率")}</th>` : ``}
          `
          ).join("")}
        </tr>
      </thead>
    `;

    const gTbody = `
      <tbody>
        ${
          gRows.length
            ? gRows
                .map((gr) => {
                  const tds = [];
                  tds.push(`<td>${esc(gr.group)}</td>`);
                  tds.push(`<td class="num">${esc(gr.storeCount)}</td>`);

                  for (const cat of AU_CATS) {
                    const q = gr[`${cat.key}_qty`] ?? 0;
                    const rate = gr[`${cat.key}_rate`] ?? 0;
                    tds.push(`<td class="num">${esc(q)}</td>`);
                    if (showAttach) {
                      tds.push(`<td class="num">${esc(rate)}%</td>`);
                    }
                  }

                  return `<tr>${tds.join("")}</tr>`;
                })
                .join("")
            : `<tr><td colspan="999" class="muted">グループ集計がありません</td></tr>`
        }
      </tbody>
    `;

    const html = `
      ${notice("ライフデザイン集計（モック）", [
        "列構成/並び/見出し（auPAY帯＋カテゴリ＋販売数/付帯率）は提示画像を正として反映",
        "店舗名は sticky 固定（横スクロールでも見える）",
        "付帯率はトグルで表示/非表示（localStorage保存）",
        "表下部にグループ別合計を表示（ツールバーの並び替えは反映しない）",
      ])}

      <div class="tableWrap">
        <div class="thead">
          <div>
            <div class="tTitle">ライフデザイン集計</div>
            <div class="muted small">
              期間: <b>${esc(f.start)}</b> ～ <b>${esc(f.end)}</b> /
              対象店舗: <b>${storesFiltered.length}</b>件
            </div>
          </div>
          <div class="tTools">
            <label class="check" style="margin:0;">
              <input type="checkbox" id="lifeShowAttach" ${
                showAttach ? "checked" : ""
              }>
              <span>付帯率を表示</span>
            </label>
            <button class="btn ghost" data-csv="tblLife">CSV</button>
          </div>
        </div>

        <div class="scrollX">
          <table id="tblLife">
            ${thead}
            ${tbody}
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
            <button class="btn ghost" data-csv="tblLifeGroup">CSV</button>
          </div>
        </div>

        <div class="scrollX">
          <table id="tblLifeGroup">
            ${gThead}
            ${gTbody}
          </table>
        </div>
      </div>
    `;

    const onMount = () => {
      document
        .getElementById("lifeShowAttach")
        ?.addEventListener("change", (e) => {
          saveJSON(LS_LIFE_SHOW_ATTACH, !!e.target.checked);
          window.App.render();
        });
    };

    return { html, onMount };
  }

  window.Pages = window.Pages || {};
  window.Pages.life = { render };
})();
