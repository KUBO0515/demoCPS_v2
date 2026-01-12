(function () {
  const { esc, round1, mulberry32 } = window.Utils;
  const { LS, loadJSON } = window.Storage;
  const { notice } = window.UI;

  // ===== CSV(総販集計ダッシュボード)のヘッダ（Excelの段組を維持） =====
  // ※改行は <br> に変換して表示
  const H_SHOP_NAME = "ｼｮｯﾌﾟ名";
  const H_NOTE = "実行計画・・・マモ・法人入らない";
  const H_KPI = "KPI";

  const H_G_NEW = "新規";
  const H_G_CHG = "機種変更";
  const H_G_MOVE = "グループ内移行";
  const H_G_SINGLE = "端末単体";

  const H_AU = "au回線";
  const H_UQ = "UQ回線";
  const H_2B = "２B";

  // leaf headers（col4〜col46）
  const LEAF = {
    4: "新規\n端末",
    5: "新規\nSIM",
    6: "MNP\n端末",
    7: "MNP\nSIM",
    8: "新規\n端末",
    9: "新規\nSIM",
    10: "MNP\n端末",
    11: "MNP\nSIM",
    12: "新規\n小計",
    13: "MNP\n小計",
    14: "新規\nMNP\n合計",
    15: "マモ",
    16: "TAB",
    17: "DATA",
    18: "Wi MAX",
    19: "法人\n(HS)",
    20: "法人\n(HS以外)",
    21: "新規\n総計",
    22: "機変\n端末",
    23: "機変\nSIM",
    24: "機変\n端末",
    25: "機変\nSIM",
    26: "機変\n合計",
    27: "マモ",
    28: "TAB",
    29: "DATA",
    30: "Wi MAX",
    31: "法人\n(HS)",
    32: "法人\n(HS以外)",
    33: "機変\n総計",
    34: "アップ\nセル端末",
    35: "アップ\nセルSIM",
    36: "ダウン\nセル端末",
    37: "ダウン\nセルSIM",
    38: "法人\nグループ内移行合計",
    39: "グループ内移行合計",
    40: "端末単体",
    41: "総販計",
    42: "新規MNP\n端末\n構成比",
    43: "新規端末構成比",
    44: "MNP端末構成比",
    45: "MNP\n構成比",
    46: "au回線\n構成比",
  };

  const KPI_COLS = new Set([42, 43, 44, 45, 46]);

  // ★画像どおり：合計系の「列」だけ色を変える対象
  // 2B新規MNP合計(14) / 新規総計(21) / 2B機変合計(26) / 機変総計(33) / 端末単体(40) / 総販計(41)
  const TOTAL_HL_COLS = new Set([14, 21, 26, 33, 40, 41]);

  // ★グループ別集計で出す列（同じ6列）
  const GROUP_SUMMARY_COLS = [14, 21, 26, 33, 40, 41];

  // ===== ブロック判定（画像の色分け用 class）=====
  const blockClassByCol = (i) => {
    if (i >= 4 && i <= 21) return "blk-new"; // 新規
    if (i >= 22 && i <= 33) return "blk-chg"; // 機種変更
    if (i >= 34 && i <= 39) return "blk-move"; // グループ内移行
    if (i === 40) return "blk-single"; // 端末単体
    if (i === 41) return "blk-sum"; // 総販計
    if (i >= 42) return "blk-kpi"; // KPI
    return "";
  };

  const escBR = (s) => esc(String(s || "")).replace(/\n/g, "<br>");

  const joinCls = (...xs) => xs.filter(Boolean).join(" ").trim();

  function hash32(str) {
    // FNV-1a 32bit
    const s = String(str || "");
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function int(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.trunc(n);
  }

  function buildStoreAliasMaps(masters) {
    const stores = masters.stores || [];
    const storeAlias = masters.store_alias || [];

    const storeByCode = new Map(
      stores.map((s) => [String(s.store_code || ""), s])
    );
    const aliasByCode = new Map(
      storeAlias
        .filter((a) => a && a.store_code)
        .map((a) => [
          String(a.store_code || ""),
          String(a.store_short_name || "").trim(),
        ])
    );

    // フォールバック：au Style / UQスポット を落として短く表示（alias未設定時のみ）
    const fallbackShort = (full) => {
      const s = String(full || "").trim();
      const t = s
        .replace(/^au\s*Style\s*/i, "")
        .replace(/^UQ\s*スポット\s*/i, "")
        .trim();
      return t || s;
    };

    const displayName = (code) => {
      const c = String(code || "").trim();
      const a = aliasByCode.get(c);
      if (a) return a;
      const st = storeByCode.get(c);
      return fallbackShort(st?.store_name || c);
    };

    return { storeByCode, aliasByCode, displayName };
  }

  // ---------------------------
  // ダミー生成（現状維持）
  // ---------------------------
  function genDummyRow(storeCode, start, end) {
    const seed = hash32(`${storeCode}|${start}|${end}|souhan`);
    const rnd = mulberry32 ? mulberry32(seed) : () => Math.random();

    const intR = (min, max) => Math.floor(rnd() * (max - min + 1)) + min;

    const v = {};

    // ===== 新規/MNP（au/UQ） =====
    const au_new_dev = intR(0, 18);
    const au_new_sim = intR(0, 10);
    const au_mnp_dev = intR(0, 14);
    const au_mnp_sim = intR(0, 8);

    const uq_new_dev = intR(0, 12);
    const uq_new_sim = intR(0, 8);
    const uq_mnp_dev = intR(0, 10);
    const uq_mnp_sim = intR(0, 6);

    v[4] = au_new_dev;
    v[5] = au_new_sim;
    v[6] = au_mnp_dev;
    v[7] = au_mnp_sim;
    v[8] = uq_new_dev;
    v[9] = uq_new_sim;
    v[10] = uq_mnp_dev;
    v[11] = uq_mnp_sim;

    const new_sub = au_new_dev + au_new_sim + uq_new_dev + uq_new_sim;
    const mnp_sub = au_mnp_dev + au_mnp_sim + uq_mnp_dev + uq_mnp_sim;
    const new_mnp_total = new_sub + mnp_sub;

    v[12] = new_sub;
    v[13] = mnp_sub;
    v[14] = new_mnp_total;

    // 新規総計ブレイクダウン
    const split6 = (total) => {
      const w = Array.from({ length: 6 }, () => rnd() + 0.05);
      const sum = w.reduce((a, b) => a + b, 0);
      const raw = w.map((x) => Math.floor(total * (x / sum)));
      let diff = total - raw.reduce((a, b) => a + b, 0);
      for (let i = 0; diff > 0; i = (i + 1) % 6) {
        raw[i]++;
        diff--;
      }
      return raw;
    };
    const b1 = split6(new_mnp_total);
    v[15] = b1[0];
    v[16] = b1[1];
    v[17] = b1[2];
    v[18] = b1[3];
    v[19] = b1[4];
    v[20] = b1[5];

    v[21] = new_mnp_total;

    // ===== 機変（au/UQ） =====
    const au_chg_dev = intR(0, 14);
    const au_chg_sim = intR(0, 8);
    const uq_chg_dev = intR(0, 10);
    const uq_chg_sim = intR(0, 6);

    v[22] = au_chg_dev;
    v[23] = au_chg_sim;
    v[24] = uq_chg_dev;
    v[25] = uq_chg_sim;
    const chg_total = au_chg_dev + au_chg_sim + uq_chg_dev + uq_chg_sim;
    v[26] = chg_total;

    const b2 = split6(chg_total);
    v[27] = b2[0];
    v[28] = b2[1];
    v[29] = b2[2];
    v[30] = b2[3];
    v[31] = b2[4];
    v[32] = b2[5];

    v[33] = chg_total;

    // ===== グループ内移行 / アップダウン =====
    const up_cell_dev = intR(0, 6);
    const up_cell_sim = intR(0, 4);
    const down_cell_dev = intR(0, 6);
    const down_cell_sim = intR(0, 4);

    v[34] = up_cell_dev;
    v[35] = up_cell_sim;
    v[36] = down_cell_dev;
    v[37] = down_cell_sim;

    const corp_move = intR(0, 4);
    v[38] = corp_move;

    const move_total =
      up_cell_dev + up_cell_sim + down_cell_dev + down_cell_sim + corp_move;
    v[39] = move_total;

    // ===== 端末単体 =====
    const single_dev = intR(0, 8);
    v[40] = single_dev;

    // ===== 総販計 =====
    const souhan_total = v[21] + v[33] + v[39] + v[40];
    v[41] = souhan_total;

    // ===== KPI =====
    const new_mnp_device = au_new_dev + au_mnp_dev + uq_new_dev + uq_mnp_dev;
    const new_device = au_new_dev + uq_new_dev;
    const mnp_device = au_mnp_dev + uq_mnp_dev;
    const denom_souhan = Math.max(1, souhan_total);
    const denom_new = Math.max(1, v[21]);

    v[42] = round1((new_mnp_device / denom_souhan) * 100);
    v[43] = round1((new_device / denom_new) * 100);
    v[44] = round1((mnp_device / denom_new) * 100);
    v[45] = round1((mnp_sub / denom_new) * 100);
    v[46] = round1(
      ((au_new_dev + au_new_sim + au_mnp_dev + au_mnp_sim) / denom_new) * 100
    );

    return v;
  }

  // ---------------------------
  // Perf参照（整合）：storeAgg[store_code].souhan から 4..46 を復元
  // ---------------------------
  function getSouhanCell(souhanObj, idx) {
    if (!souhanObj) return undefined;
    if (souhanObj.cells && souhanObj.cells[idx] != null)
      return souhanObj.cells[idx];
    if (Array.isArray(souhanObj.v) && souhanObj.v[idx] != null)
      return souhanObj.v[idx];
    if (Object.prototype.hasOwnProperty.call(souhanObj, String(idx)))
      return souhanObj[String(idx)];
    if (Object.prototype.hasOwnProperty.call(souhanObj, idx))
      return souhanObj[idx];
    return undefined;
  }

  function split6Stable(total, seedKey) {
    const rnd = mulberry32 ? mulberry32(hash32(seedKey)) : () => Math.random();
    const w = Array.from({ length: 6 }, () => rnd() + 0.05);
    const sum = w.reduce((a, b) => a + b, 0);
    const raw = w.map((x) => Math.floor(total * (x / sum)));
    let diff = total - raw.reduce((a, b) => a + b, 0);
    for (let i = 0; diff > 0; i = (i + 1) % 6) {
      raw[i]++;
      diff--;
    }
    return raw;
  }

  function buildFromPerfOrNull(masters, storeCode, start, end, agg) {
    const souhan = agg?.souhan;
    if (!souhan) return null;

    const v = {};
    let filled = 0;
    for (let i = 4; i <= 46; i++) {
      const x = getSouhanCell(souhan, i);
      if (x != null) {
        v[i] = x;
        filled++;
      }
    }
    if (filled >= 35) {
      return v;
    }

    const n = souhan;

    const au_new_dev = int(
      n.au_new_dev ??
        n.au_new_device ??
        n.au_new_device_qty ??
        getSouhanCell(n, 4) ??
        0
    );
    const au_new_sim = int(
      n.au_new_sim ?? n.au_new_sim_qty ?? getSouhanCell(n, 5) ?? 0
    );
    const au_mnp_dev = int(
      n.au_mnp_dev ??
        n.au_mnp_device ??
        n.au_mnp_device_qty ??
        getSouhanCell(n, 6) ??
        0
    );
    const au_mnp_sim = int(
      n.au_mnp_sim ?? n.au_mnp_sim_qty ?? getSouhanCell(n, 7) ?? 0
    );

    const uq_new_dev = int(
      n.uq_new_dev ??
        n.uq_new_device ??
        n.uq_new_device_qty ??
        getSouhanCell(n, 8) ??
        0
    );
    const uq_new_sim = int(
      n.uq_new_sim ?? n.uq_new_sim_qty ?? getSouhanCell(n, 9) ?? 0
    );
    const uq_mnp_dev = int(
      n.uq_mnp_dev ??
        n.uq_mnp_device ??
        n.uq_mnp_device_qty ??
        getSouhanCell(n, 10) ??
        0
    );
    const uq_mnp_sim = int(
      n.uq_mnp_sim ?? n.uq_mnp_sim_qty ?? getSouhanCell(n, 11) ?? 0
    );

    v[4] = v[4] != null ? v[4] : au_new_dev;
    v[5] = v[5] != null ? v[5] : au_new_sim;
    v[6] = v[6] != null ? v[6] : au_mnp_dev;
    v[7] = v[7] != null ? v[7] : au_mnp_sim;
    v[8] = v[8] != null ? v[8] : uq_new_dev;
    v[9] = v[9] != null ? v[9] : uq_new_sim;
    v[10] = v[10] != null ? v[10] : uq_mnp_dev;
    v[11] = v[11] != null ? v[11] : uq_mnp_sim;

    const new_sub = int(v[4]) + int(v[5]) + int(v[8]) + int(v[9]);
    const mnp_sub = int(v[6]) + int(v[7]) + int(v[10]) + int(v[11]);
    const new_mnp_total = new_sub + mnp_sub;

    v[12] = v[12] != null ? v[12] : new_sub;
    v[13] = v[13] != null ? v[13] : mnp_sub;
    v[14] = v[14] != null ? v[14] : new_mnp_total;

    if ([15, 16, 17, 18, 19, 20].some((i) => v[i] == null)) {
      if (n.new_breakdown && typeof n.new_breakdown === "object") {
        v[15] = v[15] != null ? v[15] : int(n.new_breakdown.mamo ?? 0);
        v[16] = v[16] != null ? v[16] : int(n.new_breakdown.tab ?? 0);
        v[17] = v[17] != null ? v[17] : int(n.new_breakdown.data ?? 0);
        v[18] = v[18] != null ? v[18] : int(n.new_breakdown.wimax ?? 0);
        v[19] = v[19] != null ? v[19] : int(n.new_breakdown.corp_hs ?? 0);
        v[20] = v[20] != null ? v[20] : int(n.new_breakdown.corp_other ?? 0);
      } else {
        const b = split6Stable(
          new_mnp_total,
          `${storeCode}|${start}|${end}|souhan|new_break`
        );
        v[15] = v[15] != null ? v[15] : b[0];
        v[16] = v[16] != null ? v[16] : b[1];
        v[17] = v[17] != null ? v[17] : b[2];
        v[18] = v[18] != null ? v[18] : b[3];
        v[19] = v[19] != null ? v[19] : b[4];
        v[20] = v[20] != null ? v[20] : b[5];
      }
    }

    v[21] = v[21] != null ? v[21] : new_mnp_total;

    const au_chg_dev = int(
      n.au_chg_dev ??
        n.au_chg_device ??
        n.au_chg_device_qty ??
        getSouhanCell(n, 22) ??
        0
    );
    const au_chg_sim = int(
      n.au_chg_sim ?? n.au_chg_sim_qty ?? getSouhanCell(n, 23) ?? 0
    );
    const uq_chg_dev = int(
      n.uq_chg_dev ??
        n.uq_chg_device ??
        n.uq_chg_device_qty ??
        getSouhanCell(n, 24) ??
        0
    );
    const uq_chg_sim = int(
      n.uq_chg_sim ?? n.uq_chg_sim_qty ?? getSouhanCell(n, 25) ?? 0
    );

    v[22] = v[22] != null ? v[22] : au_chg_dev;
    v[23] = v[23] != null ? v[23] : au_chg_sim;
    v[24] = v[24] != null ? v[24] : uq_chg_dev;
    v[25] = v[25] != null ? v[25] : uq_chg_sim;

    const chg_total = int(v[22]) + int(v[23]) + int(v[24]) + int(v[25]);
    v[26] = v[26] != null ? v[26] : chg_total;

    if ([27, 28, 29, 30, 31, 32].some((i) => v[i] == null)) {
      if (n.chg_breakdown && typeof n.chg_breakdown === "object") {
        v[27] = v[27] != null ? v[27] : int(n.chg_breakdown.mamo ?? 0);
        v[28] = v[28] != null ? v[28] : int(n.chg_breakdown.tab ?? 0);
        v[29] = v[29] != null ? v[29] : int(n.chg_breakdown.data ?? 0);
        v[30] = v[30] != null ? v[30] : int(n.chg_breakdown.wimax ?? 0);
        v[31] = v[31] != null ? v[31] : int(n.chg_breakdown.corp_hs ?? 0);
        v[32] = v[32] != null ? v[32] : int(n.chg_breakdown.corp_other ?? 0);
      } else {
        const b = split6Stable(
          chg_total,
          `${storeCode}|${start}|${end}|souhan|chg_break`
        );
        v[27] = v[27] != null ? v[27] : b[0];
        v[28] = v[28] != null ? v[28] : b[1];
        v[29] = v[29] != null ? v[29] : b[2];
        v[30] = v[30] != null ? v[30] : b[3];
        v[31] = v[31] != null ? v[31] : b[4];
        v[32] = v[32] != null ? v[32] : b[5];
      }
    }

    v[33] = v[33] != null ? v[33] : chg_total;

    v[34] = v[34] != null ? v[34] : int(n.up_cell_dev ?? n.up_device ?? 0);
    v[35] = v[35] != null ? v[35] : int(n.up_cell_sim ?? n.up_sim ?? 0);
    v[36] = v[36] != null ? v[36] : int(n.down_cell_dev ?? n.down_device ?? 0);
    v[37] = v[37] != null ? v[37] : int(n.down_cell_sim ?? n.down_sim ?? 0);

    v[38] = v[38] != null ? v[38] : int(n.corp_move ?? n.corp_group_move ?? 0);

    const move_total =
      int(v[34]) + int(v[35]) + int(v[36]) + int(v[37]) + int(v[38]);
    v[39] = v[39] != null ? v[39] : move_total;

    v[40] = v[40] != null ? v[40] : int(n.single_dev ?? n.single_device ?? 0);

    const souhan_total = int(v[21]) + int(v[33]) + int(v[39]) + int(v[40]);
    v[41] = v[41] != null ? v[41] : souhan_total;

    // KPI 42..46（未設定なら算出）
    const new_mnp_device = int(v[4]) + int(v[6]) + int(v[8]) + int(v[10]);
    const new_device = int(v[4]) + int(v[8]);
    const mnp_device = int(v[6]) + int(v[10]);
    const denom_souhan = Math.max(1, int(v[41]));
    const denom_new = Math.max(1, int(v[21]));

    v[42] =
      v[42] != null ? v[42] : round1((new_mnp_device / denom_souhan) * 100);
    v[43] = v[43] != null ? v[43] : round1((new_device / denom_new) * 100);
    v[44] = v[44] != null ? v[44] : round1((mnp_device / denom_new) * 100);
    v[45] = v[45] != null ? v[45] : round1((int(v[13]) / denom_new) * 100);
    v[46] =
      v[46] != null
        ? v[46]
        : round1(
            ((int(v[4]) + int(v[5]) + int(v[6]) + int(v[7])) / denom_new) * 100
          );

    return v;
  }

  // ★配列フィルタ（空配列=全件）
  const inFilter = (arr, v) =>
    !Array.isArray(arr) ||
    arr.length === 0 ||
    arr.includes(String(v ?? "").trim());

  // ★グループ集計用
  function sumFor(rows) {
    const sum = {};
    for (let i = 4; i <= 41; i++) sum[i] = 0;
    rows.forEach((r) => {
      for (let i = 4; i <= 41; i++) {
        sum[i] = int(sum[i]) + int(r.data?.[i]);
      }
    });
    // KPIは必要なら後で追加できるように一応算出して返す
    const new_mnp_device =
      int(sum[4]) + int(sum[6]) + int(sum[8]) + int(sum[10]);
    const new_device = int(sum[4]) + int(sum[8]);
    const mnp_device = int(sum[6]) + int(sum[10]);
    const denom_souhan = Math.max(1, int(sum[41]));
    const denom_new = Math.max(1, int(sum[21]));
    sum[42] = round1((new_mnp_device / denom_souhan) * 100);
    sum[43] = round1((new_device / denom_new) * 100);
    sum[44] = round1((mnp_device / denom_new) * 100);
    sum[45] = round1((int(sum[13]) / denom_new) * 100);
    sum[46] = round1(
      ((int(sum[4]) + int(sum[5]) + int(sum[6]) + int(sum[7])) / denom_new) *
        100
    );
    return sum;
  }

  function render() {
    const state = window.App.getState();
    const f = state.filters;

    const masters = loadJSON(LS.masters, {});
    const stores = masters.stores || [];

    const { displayName } = buildStoreAliasMaps(masters);
    const kw = String(f.keyword || "")
      .trim()
      .toLowerCase();

    // stores 絞り込み（配列対応：グループin AND リーダーin AND 種別in AND 店舗in）
    const filteredStores = stores.filter((s) => {
      const g = String(s.group || "").trim();
      const lid = String(s.leader_emp_id || "").trim();
      const code = String(s.store_code || "").trim();
      const stype = String(s.store_type || "other").trim();

      if (!inFilter(f.group, g)) return false;
      if (!inFilter(f.leader_emp_id, lid)) return false;
      if (!inFilter(f.store_type, stype)) return false;
      if (!inFilter(f.store_code, code)) return false;

      if (kw) {
        const nm = displayName(code);
        const full = String(s.store_name || "");
        const hit =
          code.toLowerCase().includes(kw) ||
          nm.toLowerCase().includes(kw) ||
          full.toLowerCase().includes(kw) ||
          g.toLowerCase().includes(kw) ||
          lid.toLowerCase().includes(kw) ||
          stype.toLowerCase().includes(kw) ||
          String(s.leader || "")
            .toLowerCase()
            .includes(kw);
        if (!hit) return false;
      }
      return true;
    });

    // Perf（整合）
    const Perf = window.Storage?.Perf;
    const perfAgg =
      Perf && typeof Perf.buildAgg === "function"
        ? Perf.buildAgg(masters, f)
        : null;

    // 表（店舗行）: 店舗名→コード（安定）
    const rows = [...filteredStores]
      .sort(
        (a, b) =>
          String(displayName(a.store_code || "")).localeCompare(
            String(displayName(b.store_code || "")),
            "ja"
          ) ||
          String(a.store_code || "").localeCompare(
            String(b.store_code || ""),
            "ja"
          )
      )
      .map((s, idx) => {
        const code = String(s.store_code || "").trim();
        const agg = perfAgg?.storeAgg?.[code];
        const fromPerf = buildFromPerfOrNull(
          masters,
          code,
          f.start,
          f.end,
          agg
        );
        const data = fromPerf || genDummyRow(code, f.start, f.end);
        return {
          idx,
          store: s,
          code,
          name: displayName(code),
          group: String(s.group || "").trim() || "（未設定）",
          data,
        };
      });

    // ★グループ別集計（ソートは固定：グループ名昇順）
    const groupMap = new Map();
    rows.forEach((r) => {
      const g = r.group || "（未設定）";
      if (!groupMap.has(g)) groupMap.set(g, []);
      groupMap.get(g).push(r);
    });

    const groupKeys = Array.from(groupMap.keys()).sort((a, b) =>
      a.localeCompare(b, "ja")
    );
    const groupSummary = groupKeys.map((g) => {
      const list = groupMap.get(g) || [];
      return { group: g, stores: list.length, sum: sumFor(list) };
    });

    const allTotal = sumFor(rows);

    const groupSummaryHtml = `
      <div class="tableWrap groupSummary">
        <div class="thead">
          <div>
            <div class="tTitle">グループ別合計（総販）</div>
            <div class="muted small">※この集計ブロックは、ツールバーの並び替えは反映しません（グループ名順）</div>
          </div>
        </div>

        <div class="scrollX">
          <table id="tblSouhanGroupSummary">
            <thead>
              <tr>
                <th class="sticky-col">グループ</th>
                <th>店舗数</th>
                ${GROUP_SUMMARY_COLS.map((i) => {
                  return `<th class="${joinCls(
                    blockClassByCol(i),
                    "col-total"
                  )}">${escBR(LEAF[i] || String(i))}</th>`;
                }).join("")}
              </tr>
            </thead>
            <tbody>
              ${
                groupSummary.length
                  ? groupSummary
                      .map((r) => {
                        return `
                    <tr>
                      <td class="sticky-col">${esc(r.group)}</td>
                      <td class="num">${esc(String(r.stores))}</td>
                      ${GROUP_SUMMARY_COLS.map((i) => {
                        const v = r.sum?.[i] ?? 0;
                        return `<td class="${joinCls(
                          "num",
                          blockClassByCol(i),
                          "col-total"
                        )}">${esc(String(v))}</td>`;
                      }).join("")}
                    </tr>
                  `;
                      })
                      .join("")
                  : `<tr><td colspan="${
                      2 + GROUP_SUMMARY_COLS.length
                    }" class="muted">対象データがありません</td></tr>`
              }
              ${
                rows.length
                  ? `
                  <tr class="row-total">
                    <td class="sticky-col">合計</td>
                    <td class="num">${esc(String(rows.length))}</td>
                    ${GROUP_SUMMARY_COLS.map((i) => {
                      const v = allTotal?.[i] ?? 0;
                      return `<td class="${joinCls(
                        "num",
                        blockClassByCol(i),
                        "col-total"
                      )}">${esc(String(v))}</td>`;
                    }).join("")}
                  </tr>
                `
                  : ``
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    const html = `
      ${notice("総販集計（モック）", [
        "カラム構成は「総販集計ダッシュボード(サンプル)」の段組ヘッダを維持",
        "数値は「個人→店舗集計」の整合データ（Perfがある場合）／無い場合は安定ダミー",
        "店舗名表示は「店舗名称略称マスタ（store_alias）」優先（未設定時は短縮表示）",
        "画像どおり：合計系の列だけ col-total クラスを付与（色はCSS側で調整）",
        "画像どおり：ブロック帯用に blk-* クラスを付与（色はCSS側で調整）",
        "★ずれ対策：仕切り列(gap-col)を rowspan=4 の単一セルに統一",
        "表の下にグループ別合計（同じ合計列）を表示",
      ])}

      <div class="tableWrap">
        <div class="thead">
          <div>
            <div class="tTitle">総販集計</div>
            <div class="muted small">
              期間: <b>${esc(f.start)}</b> 〜 <b>${esc(f.end)}</b> /
              表示店舗: <b>${rows.length}</b>件
            </div>
          </div>
          <div class="tTools">
            <button class="btn ghost" data-csv="tblSouhan">CSVエクスポート</button>
          </div>
        </div>

        <div class="scrollX">
          <table id="tblSouhan">
            <thead>
              <tr>
                <th rowspan="4">No</th>
                <th rowspan="4" class="sticky-col">${escBR(H_SHOP_NAME)}</th>

                <th rowspan="4" class="blk-note gap-col"></th>

                <th colspan="38" class="blk-note note-title">${escBR(
                  H_NOTE
                )}</th>
                <th colspan="5" rowspan="3" class="blk-kpi">${escBR(H_KPI)}</th>
              </tr>

              <tr>
                
                <th colspan="18" class="blk-new">${escBR(H_G_NEW)}</th>
                <th colspan="12" class="blk-chg">${escBR(H_G_CHG)}</th>
                <th colspan="6" class="blk-move">${escBR(H_G_MOVE)}</th>
                <th colspan="2" class="blk-single">${escBR(H_G_SINGLE)}</th>
              </tr>

              <tr>
                <th colspan="4" class="blk-new">${escBR(H_AU)}</th>
                <th colspan="4" class="blk-new">${escBR(H_UQ)}</th>
                <th colspan="3" class="blk-new">${escBR(H_2B)}</th>
                <th colspan="6" class="blk-new"></th>
                <th colspan="1" class="blk-new"></th>

                <th colspan="2" class="blk-chg">${escBR(H_AU)}</th>
                <th colspan="2" class="blk-chg">${escBR(H_UQ)}</th>
                <th colspan="1" class="blk-chg">${escBR(H_2B)}</th>
                <th colspan="7" class="blk-chg"></th>

                <th colspan="6" class="blk-move"></th>

                <th colspan="2" class="blk-single"></th>
              </tr>

              <tr>
                ${Array.from({ length: 38 }, (_, k) => {
                  const idx = 4 + k; // 4..41
                  const blk = blockClassByCol(idx);
                  const isTotal = TOTAL_HL_COLS.has(idx);
                  return `<th class="${joinCls(
                    blk,
                    isTotal ? "col-total" : ""
                  )}">${escBR(LEAF[idx] || "")}</th>`;
                }).join("")}
                ${[42, 43, 44, 45, 46]
                  .map((i) => {
                    const blk = blockClassByCol(i);
                    return `<th class="${joinCls(blk)}">${escBR(
                      LEAF[i] || ""
                    )}</th>`;
                  })
                  .join("")}
              </tr>
            </thead>

            <tbody>
              ${
                rows.length
                  ? rows
                      .map((r) => {
                        const d = r.data;
                        const tds = [];

                        tds.push(`<td class="num">${r.idx + 1}</td>`);
                        tds.push(`<td class="sticky-col">${esc(r.name)}</td>`);
                        tds.push(`<td class="gap-col"></td>`);

                        for (let i = 4; i <= 46; i++) {
                          const val = d[i] ?? "";
                          const blk = blockClassByCol(i);
                          const isHL = TOTAL_HL_COLS.has(i);
                          const cls = joinCls(
                            "num",
                            blk,
                            isHL ? "col-total" : ""
                          );
                          if (KPI_COLS.has(i)) {
                            tds.push(
                              `<td class="${cls}">${esc(String(val))}%</td>`
                            );
                          } else {
                            tds.push(
                              `<td class="${cls}">${esc(String(val))}</td>`
                            );
                          }
                        }

                        return `<tr>${tds.join("")}</tr>`;
                      })
                      .join("")
                  : `<tr><td colspan="46" class="muted">データがありません（フィルタ条件をご確認ください）</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      ${groupSummaryHtml}
    `;

    return { html, onMount: () => {} };
  }

  window.Pages = window.Pages || {};
  window.Pages.souhan = { render };
})();
