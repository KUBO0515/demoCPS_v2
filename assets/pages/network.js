(function () {
  const { esc } = window.Utils;
  const { LS, loadJSON } = window.Storage;
  const { notice } = window.UI;

  // =========================================================
  // ネットワーク（画像準拠）
  // - 表示列から「店舗コード」は削除（内部の絞り込み/表示名解決には使用）
  // - 段組ヘッダ：固定 / ルータ
  // - 帯色：blk-* クラスで制御（CSSは #tblNetwork スコープ）
  // - 重要列：小計/合計に col-sub / col-total
  // - 既存フィルタ（配列）・店舗略称ロジック・安定ダミー挙動は維持
  // =========================================================

  // 列定義（表示列すべて）
  const COLS = [
    { idx: 0, key: "no", cls: "num col-no" },

    // 店舗コードは「表示しない」。店舗名のみ表示（sticky）
    { idx: 1, key: "store_name", cls: "col-store-name sticky-col" },

    // --- 固定（各サービス） ---
    // auひかり
    { idx: 2, key: "auh_shop", cls: "num blk-auh" },
    { idx: 3, key: "auh_toss", cls: "num blk-auh" },
    { idx: 4, key: "auh_sub", cls: "num blk-auh col-sub" },

    // コミュファ光
    { idx: 5, key: "com_shop", cls: "num blk-com" },
    { idx: 6, key: "com_toss", cls: "num blk-com" },
    { idx: 7, key: "com_sub", cls: "num blk-com col-sub" },

    // ビッグローブ光
    { idx: 8, key: "big_shop", cls: "num blk-big" },
    { idx: 9, key: "big_toss", cls: "num blk-big" },
    { idx: 10, key: "big_sub", cls: "num blk-big col-sub" },

    // CATV
    { idx: 11, key: "catv_new", cls: "num blk-catv" },
    { idx: 12, key: "catv_add", cls: "num blk-catv" },

    // J:COM光
    { idx: 13, key: "jcom_new", cls: "num blk-jcom" },
    { idx: 14, key: "jcom_add", cls: "num blk-jcom" },

    // CATV(J:COM光含み) 小計
    { idx: 15, key: "catv_jcom_new_sub", cls: "num blk-catvsum col-sub" },
    { idx: 16, key: "catv_jcom_add_sub", cls: "num blk-catvsum col-sub" },

    // 固定新規成約合計（固定 合計）
    { idx: 17, key: "fixed_new_total", cls: "num blk-fixed col-total" },

    // --- ルータ ---
    { idx: 18, key: "fixed_alt_new", cls: "num blk-alt" }, // 固定代替 新規
    { idx: 19, key: "wimax_router_new", cls: "num blk-wimax" }, // WiMAXルーター 新規

    // ルータ合計
    { idx: 20, key: "router_total", cls: "num blk-router col-total" },
  ];

  const VISIBLE_IDXS = COLS.map((c) => c.idx);

  // ===== 安定ダミー値用 =====
  function seedFromStr(str) {
    let h = 2166136261;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      let t = (a += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function int(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.trunc(n);
  }

  // ===== 店舗名：store_alias優先（未登録は店舗マスタ名）=====
  function storeDisplayName(masters, store_code) {
    const code = String(store_code || "");
    const alias = (masters.store_alias || []).find(
      (a) => String(a.store_code || "") === code
    );
    const shortName = String(alias?.store_short_name || "").trim();
    if (shortName) return shortName;

    const st = (masters.stores || []).find(
      (s) => String(s.store_code || "") === code
    );
    return st ? String(st.store_name || code) : code;
  }

  // ===== フィルタ（配列対応）=====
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
        const disp = storeDisplayName(masters, code).toLowerCase();
        const full = String(s.store_name || "").toLowerCase();

        // 既存は f.group 等が "ALL" 想定の実装だったが、
        // 他ページで配列対応しているので、両対応にして壊さない
        const inFilter = (arrOrAll, v) => {
          if (Array.isArray(arrOrAll))
            return (
              arrOrAll.length === 0 || arrOrAll.includes(String(v ?? "").trim())
            );
          if (arrOrAll == null) return true;
          const x = String(arrOrAll);
          if (x === "ALL") return true;
          return String(v ?? "").trim() === x;
        };

        if (!inFilter(f.group, group)) return false;
        if (!inFilter(f.leader_emp_id, leaderId)) return false;
        if (!inFilter(f.store_code, code)) return false;

        // store_type があるならここも追従（他ページと整合）
        if (f.store_type != null) {
          const stype = String(s.store_type || "other").trim();
          if (!inFilter(f.store_type, stype)) return false;
        }

        if (kw) {
          const hit =
            code.toLowerCase().includes(kw) ||
            disp.includes(kw) ||
            full.includes(kw) ||
            group.toLowerCase().includes(kw) ||
            leaderId.toLowerCase().includes(kw) ||
            String(s.store_type || "")
              .toLowerCase()
              .includes(kw);
          if (!hit) return false;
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

  // ===== thead（画像準拠：明示colspan/rowspan）=====
  function buildTheadNetwork() {
    const totalCols = VISIBLE_IDXS.length; // 21
    const fixedCols = 16;
    const routerCols = 3;
    const leftCols = 2; // No/店舗名

    if (leftCols + fixedCols + routerCols !== totalCols) {
      console.warn("[network] thead colspan mismatch", {
        leftCols,
        fixedCols,
        routerCols,
        totalCols,
      });
    }

    return `
      <thead>
        <tr>
          <th colspan="${leftCols}"></th>
          <th colspan="${fixedCols}" class="grp-fixed">固定</th>
          <th colspan="${routerCols}" class="grp-router">ルータ</th>
        </tr>

        <tr>
          <th rowspan="2" class="h-sticky h-no">No</th>
          <th rowspan="2" class="h-sticky h-store-name sticky-col">店舗名</th>

          <th colspan="3" class="blk-auh h-svc">auひかり</th>
          <th colspan="3" class="blk-com h-svc">コミュファ光</th>
          <th colspan="3" class="blk-big h-svc">ビッグローブ光</th>

          <th colspan="2" class="blk-catv h-svc">CATV</th>
          <th colspan="2" class="blk-jcom h-svc">J:COM光</th>
          <th colspan="2" class="blk-catvsum h-svc">CATV(J:COM光含み)</th>

          <th rowspan="2" class="blk-fixed h-svc col-total">固定新規成約合計</th>

          <th class="blk-alt h-svc">固定代替</th>
          <th class="blk-wimax h-svc">WiMAXルーター</th>
          <th rowspan="2" class="blk-router h-svc col-total">ルータ合計</th>
        </tr>

        <tr>
          <th class="blk-auh">店頭成約</th>
          <th class="blk-auh">トスアップ成約</th>
          <th class="blk-auh col-sub">成約小計</th>

          <th class="blk-com">店頭成約</th>
          <th class="blk-com">トスアップ成約</th>
          <th class="blk-com col-sub">成約小計</th>

          <th class="blk-big">店頭成約</th>
          <th class="blk-big">トスアップ成約</th>
          <th class="blk-big col-sub">成約小計</th>

          <th class="blk-catv">新規成約</th>
          <th class="blk-catv">追加成約</th>

          <th class="blk-jcom">新規成約</th>
          <th class="blk-jcom">追加成約</th>

          <th class="blk-catvsum col-sub">新規小計</th>
          <th class="blk-catvsum col-sub">追加小計</th>

          <th class="blk-alt">新規</th>
          <th class="blk-wimax">新規</th>
        </tr>
      </thead>
    `;
  }

  // ===== Perf優先（存在するなら実データ）=====
  function buildRowsFromPerf(masters, stores, f) {
    const Perf = window.Storage?.Perf;
    if (!Perf || typeof Perf.buildAgg !== "function") return null;

    const perf = Perf.buildAgg(masters, f);
    const rows = [];

    for (let i = 0; i < stores.length; i++) {
      const s = stores[i];
      const code = String(s.store_code || "");
      const agg = perf?.storeAgg?.[code];

      if (!agg || !agg.network) {
        return null; // 安全に全体フォールバック
      }

      const n = agg.network || {};

      // auひかり（NET/TEL/TVを合算）
      const auh_shop =
        int(n.auh_shop_net) + int(n.auh_shop_tel) + int(n.auh_shop_tv);
      const auh_toss =
        int(n.auh_toss_net) + int(n.auh_toss_tel) + int(n.auh_toss_tv);

      // コミュファ光（NET/TEL/TVを合算）
      const com_shop =
        int(n.com_shop_net) + int(n.com_shop_tel) + int(n.com_shop_tv);
      const com_toss =
        int(n.com_toss_net) + int(n.com_toss_tel) + int(n.com_toss_tv);

      // ビッグローブ光
      const big_shop = int(n.big_shop ?? 0);
      const big_toss = int(n.big_toss ?? 0);

      // CATV / J:COM
      const catv_new = int(n.catv_new ?? 0);
      const catv_add = int(n.catv_add ?? 0);
      const jcom_new = int(n.jcom_new ?? 0);
      const jcom_add = int(n.jcom_add ?? 0);

      // ルータ系
      const fixed_alt_new = int(n.fixed_alt_new ?? 0);
      const wimax_router_new = int(n.wimax_router_new ?? 0);

      // 小計/合計
      const auh_sub = auh_shop + auh_toss;
      const com_sub = com_shop + com_toss;
      const big_sub = big_shop + big_toss;

      const catv_jcom_new_sub = catv_new + jcom_new;
      const catv_jcom_add_sub = catv_add + jcom_add;

      const fixed_new_total = Number.isFinite(Number(n.fixed_new_all))
        ? int(n.fixed_new_all)
        : auh_sub +
          com_sub +
          big_sub +
          catv_new +
          catv_add +
          jcom_new +
          jcom_add;

      const router_total = Number.isFinite(Number(n.router_all))
        ? int(n.router_all)
        : fixed_alt_new + wimax_router_new;

      rows.push({
        no: i + 1,
        store_code: code, // 表示しないが内部保持
        store_name: storeDisplayName(masters, code),

        auh_shop,
        auh_toss,
        auh_sub,
        com_shop,
        com_toss,
        com_sub,
        big_shop,
        big_toss,
        big_sub,

        catv_new,
        catv_add,
        jcom_new,
        jcom_add,

        catv_jcom_new_sub,
        catv_jcom_add_sub,

        fixed_new_total,

        fixed_alt_new,
        wimax_router_new,
        router_total,
      });
    }

    return rows;
  }

  // ===== 安定ダミー =====
  function buildRowsDummy(masters, stores, f) {
    const rows = [];
    for (let i = 0; i < stores.length; i++) {
      const s = stores[i];
      const code = String(s.store_code || "");
      const seed = seedFromStr(`${code}|${f.start}|${f.end}`);
      const rnd = mulberry32(seed);

      const pick = (max, allowNeg = false) => {
        let v = Math.floor(rnd() * (max + 1));
        if (allowNeg && rnd() < 0.06) v = -1;
        return v;
      };

      const auh_shop = pick(1);
      const auh_toss = pick(1);

      const com_shop = pick(14);
      const com_toss = pick(2, true);

      const big_shop = pick(3);
      const big_toss = pick(2);

      const catv_new = pick(13);
      const catv_add = pick(1);

      const jcom_new = pick(13);
      const jcom_add = pick(1);

      const fixed_alt_new = pick(5);
      const wimax_router_new = pick(5);

      const auh_sub = int(auh_shop) + int(auh_toss);
      const com_sub = int(com_shop) + int(com_toss);
      const big_sub = int(big_shop) + int(big_toss);

      const catv_jcom_new_sub = int(catv_new) + int(jcom_new);
      const catv_jcom_add_sub = int(catv_add) + int(jcom_add);

      const fixed_new_total =
        auh_sub +
        com_sub +
        big_sub +
        int(catv_new) +
        int(catv_add) +
        int(jcom_new) +
        int(jcom_add);

      const router_total = int(fixed_alt_new) + int(wimax_router_new);

      rows.push({
        no: i + 1,
        store_code: code,
        store_name: storeDisplayName(masters, code),

        auh_shop,
        auh_toss,
        auh_sub,
        com_shop,
        com_toss,
        com_sub,
        big_shop,
        big_toss,
        big_sub,

        catv_new,
        catv_add,
        jcom_new,
        jcom_add,

        catv_jcom_new_sub,
        catv_jcom_add_sub,

        fixed_new_total,

        fixed_alt_new,
        wimax_router_new,
        router_total,
      });
    }
    return rows;
  }

  function buildRows(masters, stores, f) {
    const perfRows = buildRowsFromPerf(masters, stores, f);
    if (perfRows) return perfRows;
    return buildRowsDummy(masters, stores, f);
  }

  function sumTotals(rows) {
    const totals = {};
    for (const c of COLS) {
      if (c.key === "store_name") continue;
      if (c.key === "no") continue;
      totals[c.key] = 0;
    }
    for (const r of rows) {
      for (const k in totals) {
        totals[k] += int(r[k]);
      }
    }
    return totals;
  }

  function render() {
    const state = window.App.getState();
    const masters = loadJSON(LS.masters, {});
    const f = state.filters;

    const stores = filterStores(masters, f);
    const rows = buildRows(masters, stores, f);

    const thead = buildTheadNetwork();
    const totals = sumTotals(rows);

    const tbody = rows.length
      ? rows
          .map((r) => {
            const tds = VISIBLE_IDXS.map((idx) => {
              const col = COLS.find((c) => c.idx === idx);
              const v = r[col.key];

              const cls = col.cls || "";
              return `<td class="${cls}">${esc(String(v ?? ""))}</td>`;
            }).join("");
            return `<tr>${tds}</tr>`;
          })
          .join("")
      : "";

    const tfoot = rows.length
      ? (() => {
          const tds = VISIBLE_IDXS.map((idx) => {
            const col = COLS.find((c) => c.idx === idx);

            if (col.key === "no") {
              return `<td class="muted">—</td>`;
            }
            if (col.key === "store_name") {
              return `<td class="row-total-label">合計</td>`;
            }

            const v = totals[col.key] ?? 0;
            const cls = ["row-total", col.cls || ""].filter(Boolean).join(" ");
            return `<td class="${cls}">${esc(String(v))}</td>`;
          }).join("");

          return `<tfoot><tr>${tds}</tr></tfoot>`;
        })()
      : "";

    const html = `
      ${notice("ネットワーク集計", [
        "画像準拠：段組ヘッダ（固定/ルータ）＋帯色（blk-*）＋小計/合計強調",
        "数値は「個人→店舗集計」の整合データ（Perfがある場合）／無い場合は安定ダミー",
        "店舗名は「店舗名称略称マスタ」を優先（未登録は店舗マスタ名）",
      ])}

      <div class="tableWrap">
        <div class="thead">
          <div>
            <div class="tTitle">ネットワーク集計</div>
            <div class="muted small">期間: ${esc(f.start)} ～ ${esc(
      f.end
    )} / 対象店舗: <b>${stores.length}</b>件</div>
          </div>
          <div class="tTools">
            <button class="btn ghost" data-csv="tblNetwork">CSV</button>
          </div>
        </div>

        <div class="scrollX">
          <table id="tblNetwork">
            ${thead}
            <tbody>
              ${
                tbody ||
                `<tr><td colspan="${VISIBLE_IDXS.length}" class="muted">該当データがありません（フィルタ条件を確認）</td></tr>`
              }
            </tbody>
            ${tfoot}
          </table>
        </div>
      </div>
    `;

    return { html, onMount: null };
  }

  window.Pages = window.Pages || {};
  window.Pages.network = { render };
})();
