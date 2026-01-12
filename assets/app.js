(function () {
  const { esc, todayISO, todayMinus, tableToCSV, downloadText } = window.Utils;
  const { LS, loadJSON } = window.Storage;

  const ROUTES = {
    top: { title: "TOP（Hub）", crumb: "TOP" },
    souhan: { title: "総販集計", crumb: "集計 / 総販" },
    life: { title: "ライフデザイン集計", crumb: "集計 / ライフデザイン" },
    plus1: { title: "+1達成率", crumb: "達成率 / +1" },
    network: { title: "ネットワーク集計", crumb: "集計 / ネットワーク" },
    discount: { title: "値引き実績", crumb: "実績 / 値引き" },
    ranking: {
      title: "スタッフ個人実績ランキング",
      crumb: "ランキング / 個人",
    },
    master: { title: "マスタ", crumb: "マスタ" },
  };

  const $tools = document.getElementById("tools");
  const $view = document.getElementById("view");
  const $crumb = document.getElementById("crumb");
  const $pageTitle = document.getElementById("pageTitle");
  const $pageGrid = document.getElementById("pageGrid");
  const $topLink = document.getElementById("topLink");

  // modal
  const $modal = document.getElementById("modal");
  const $modalBody = document.getElementById("modalBody");
  document
    .getElementById("helpBtn")
    .addEventListener("click", () => openModal(specMemo()));
  $modal.addEventListener("click", (e) => {
    if (e.target?.getAttribute?.("data-close")) closeModal();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  function openModal(html) {
    $modalBody.innerHTML = html;
    $modal.classList.add("open");
    $modal.setAttribute("aria-hidden", "false");
  }
  function closeModal() {
    $modal.classList.remove("open");
    $modal.setAttribute("aria-hidden", "true");
  }

  const state = {
    route: parseRoute(),
    // 空配列 = 全件
    filters: {
      start: todayMinus(7),
      end: todayISO(),
      group: [],
      leader_emp_id: [],
      store_code: [],
      store_type: [], // ["auStyle","uqSpot"]（空=全件）
      keyword: "",
    },
    ranking: { category: "souhan", metric: "souhan_qty", topN: 20 },
    masterTab: "employees",
  };

  function parseRoute() {
    const hash = (location.hash || "#/top").replace(/^#\//, "");
    const key = hash.split("?")[0];
    return ROUTES[key] ? key : "top";
  }

  function renderTools(route) {
    const masters = loadJSON(LS.masters, {});
    const stores = masters.stores || [];
    const employees = masters.employees || [];
    const empNameById = new Map(
      employees.map((e) => [String(e.emp_id || ""), String(e.emp_name || "")])
    );

    // 略称マスタ
    const aliasByCode = new Map(
      (masters.store_alias || [])
        .filter((a) => a && a.store_code)
        .map((a) => [
          String(a.store_code || ""),
          String(a.store_short_name || "").trim(),
        ])
    );

    const displayStoreName = (s) => {
      const code = String(s.store_code || "").trim();
      const a = aliasByCode.get(code);
      if (a) return a;
      const full = String(s.store_name || "").trim();
      return full.replace(/^au\s*Style\s*/i, "").trim() || full || code;
    };

    const uniqSort = (arr) =>
      Array.from(
        new Set(
          (arr || []).map((v) => String(v ?? "").trim()).filter((v) => v !== "")
        )
      ).sort((a, b) => a.localeCompare(b, "ja"));

    const f = state.filters;

    const inFilter = (arr, v) =>
      !Array.isArray(arr) ||
      arr.length === 0 ||
      arr.includes(String(v ?? "").trim());

    const getGroup = (s) => String(s.group || "").trim();
    const getLeaderId = (s) => String(s.leader_emp_id || "").trim();
    const getLeaderName = (id) =>
      String(empNameById.get(String(id)) || "").trim();
    const getStoreName = (s) => displayStoreName(s);
    const getStoreCode = (s) => String(s.store_code || "").trim();
    const getStoreType = (s) => String(s.store_type || "other").trim(); // 追加列（未設定は other）

    // 安定ソート（グループ→リーダーID→店舗名→コード）
    const storesSorted = [...stores].sort(
      (a, b) =>
        getGroup(a).localeCompare(getGroup(b), "ja") ||
        getLeaderId(a).localeCompare(getLeaderId(b), "ja") ||
        getStoreName(a).localeCompare(getStoreName(b), "ja") ||
        getStoreCode(a).localeCompare(getStoreCode(b), "ja")
    );

    const groups = uniqSort(storesSorted.map((s) => getGroup(s)));

    // store_type の候補（左ツールは auStyle / uqSpot の2つのみ）
    const storeTypeOptions = [
      { value: "auStyle", label: "auStyle", search: "auStyle austyle" },
      {
        value: "uqSpot",
        label: "UQスポット",
        search: "UQスポット uq spot uqspot",
      },
    ];

    // グループ選択に応じてリーダ候補を絞る（従属挙動）
    const leaderIds = uniqSort(
      storesSorted
        .filter((s) => inFilter(f.group, getGroup(s)))
        .map((s) => getLeaderId(s))
        .filter((id) => id !== "")
    );

    // 左ツールで表示する店舗候補（グループ/リーダー/種別のみに依存）
    const storesForTool = storesSorted.filter((s) => {
      if (!inFilter(f.group, getGroup(s))) return false;
      if (!inFilter(f.leader_emp_id, getLeaderId(s))) return false;
      if (!inFilter(f.store_type, getStoreType(s))) return false;
      return true;
    });

    const storesCount = storesForTool.length;

    // checkbox list renderer（表示はスッキリ、検索は data-search を使う）
    const renderCheckList = ({
      title,
      name,
      options,
      selected,
      searchId,
      placeholder,
    }) => {
      const sel = new Set((selected || []).map((v) => String(v)));
      const count = sel.size;
      return `
        <div class="field checklist" data-checklist="${esc(name)}">
          <div class="checklist-head">
            <label>${esc(title)}</label>
            <div class="muted small">選択: <b>${count}</b></div>
          </div>
          <input class="checklist-search" type="text" id="${esc(
            searchId
          )}" placeholder="${esc(
        placeholder || "候補を検索…"
      )}" autocomplete="off">
          <div class="checklist-box" data-box="${esc(name)}">
            ${
              options.length
                ? options
                    .map((opt) => {
                      const v = String(opt.value);
                      const checked = sel.has(v) ? "checked" : "";
                      const search = String(
                        opt.search || opt.label || ""
                      ).trim();
                      return `
                <label class="checkitem" data-label="${esc(
                  opt.label
                )}" data-search="${esc(search)}">
                  <input type="checkbox" name="${esc(name)}" value="${esc(
                        v
                      )}" ${checked}>
                  <span>${esc(opt.label)}</span>
                </label>
              `;
                    })
                    .join("")
                : `<div class="muted small">（候補なし）</div>`
            }
          </div>
          <div class="row tiny">
            <button class="btn ghost xs" type="button" data-clear="${esc(
              name
            )}">選択解除</button>
            <button class="btn ghost xs" type="button" data-selectall="${esc(
              name
            )}">全選択</button>
          </div>
        </div>
      `;
    };

    // リーダー表示：氏名のみ（IDはUIに出さない）。検索では氏名 + ID どちらでもヒット
    const leaderOptions = leaderIds.map((id) => {
      const nm = getLeaderName(id);
      const label = nm || String(id); // 氏名未登録ならIDが出るが、通常は氏名運用の想定
      const search = nm ? `${nm} ${id}` : String(id);
      return { value: String(id), label, search };
    });

    // 店舗表示：店舗名のみ（コードはUIに出さない）。検索では店舗名 + コードでヒット
    const storeOptions = storesForTool.map((s) => {
      const code = getStoreCode(s);
      const name = getStoreName(s);
      const label = name || code;
      const search = `${name} ${code}`;
      return { value: code, label, search };
    });

    return `
      <div class="notice">
        <h3>ツール（検索/フィルタ）</h3>
        <ul>
          <li>マネージャー（=グループ）/ リーダー / 店舗は複数選択（チェックボックス）</li>
          <li>空（未選択）は全件扱い</li>
          <li>店舗名表示は「店舗名称略称マスタ」を優先</li>
        </ul>
        <div class="muted small">候補店舗: <b>${storesCount}</b>件</div>
      </div>

      <div class="field">
        <label>期間（開始）</label>
        <input type="date" id="fStart" value="${esc(f.start)}">
      </div>
      <div class="field">
        <label>期間（終了）</label>
        <input type="date" id="fEnd" value="${esc(f.end)}">
      </div>

      ${renderCheckList({
        title: "マネージャー（グループ）",
        name: "group",
        options: groups.map((g) => ({ value: g, label: g, search: g })),
        selected: f.group,
        searchId: "fGroupSearch",
        placeholder: "グループを検索…",
      })}

      ${renderCheckList({
        title: "リーダー",
        name: "leader_emp_id",
        options: leaderOptions,
        selected: f.leader_emp_id,
        searchId: "fLeaderSearch",
        placeholder: "リーダー名で検索…",
      })}

      ${renderCheckList({
        title: "店舗種別",
        name: "store_type",
        options: storeTypeOptions,
        selected: f.store_type,
        searchId: "fTypeSearch",
        placeholder: "種別を検索…",
      })}

      ${renderCheckList({
        title: "店舗",
        name: "store_code",
        options: storeOptions,
        selected: f.store_code,
        searchId: "fStoreSearch",
        placeholder: "店舗名で検索…",
      })}

      <div class="field">
        <label>キーワード</label>
        <input type="text" id="fKeyword" value="${esc(
          f.keyword
        )}" placeholder="例）栄 / 山田 / 端末…">
      </div>

      <div class="row">
        <button class="btn ghost" id="fReset" type="button">リセット</button>
        <button class="btn primary" id="fApply" type="button">適用</button>
      </div>
    `;
  }

  function bindTools() {
    const $apply = document.getElementById("fApply");
    if (!$apply) return;

    const snapshotDraft = () => {
      state.filters.start =
        document.getElementById("fStart")?.value || state.filters.start;
      state.filters.end =
        document.getElementById("fEnd")?.value || state.filters.end;
      state.filters.keyword =
        document.getElementById("fKeyword")?.value ?? state.filters.keyword;
    };

    const readChecked = (name) => {
      return Array.from(
        document.querySelectorAll(
          `input[type="checkbox"][name="${CSS.escape(name)}"]:checked`
        )
      )
        .map((el) => String(el.value || "").trim())
        .filter((v) => v !== "");
    };

    const applyAllFromDOM = () => {
      snapshotDraft();
      state.filters.group = readChecked("group");
      state.filters.leader_emp_id = readChecked("leader_emp_id");
      state.filters.store_type = readChecked("store_type");
      state.filters.store_code = readChecked("store_code");
    };

    // 検索（候補フィルタ表示用）: state は変えずにDOMだけ絞る
    const bindSearch = (searchId, listName) => {
      const $q = document.getElementById(searchId);
      if (!$q) return;
      $q.addEventListener("input", () => {
        const q = String($q.value || "")
          .trim()
          .toLowerCase();
        const box = document.querySelector(
          `[data-box="${CSS.escape(listName)}"]`
        );
        if (!box) return;
        box.querySelectorAll(".checkitem").forEach((li) => {
          const hay = (
            li.getAttribute("data-search") ||
            li.getAttribute("data-label") ||
            ""
          ).toLowerCase();
          li.style.display = !q || hay.includes(q) ? "" : "none";
        });
      });
    };

    bindSearch("fGroupSearch", "group");
    bindSearch("fLeaderSearch", "leader_emp_id");
    bindSearch("fTypeSearch", "store_type");
    bindSearch("fStoreSearch", "store_code");

    // クリア/全選択（現在表示中の候補に対して）
    const toolsRoot = document.getElementById("tools");
    toolsRoot?.addEventListener("click", (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;

      const clearName = t.getAttribute("data-clear");
      const allName = t.getAttribute("data-selectall");

      if (clearName) {
        toolsRoot
          .querySelectorAll(
            `input[type="checkbox"][name="${CSS.escape(clearName)}"]`
          )
          .forEach((el) => {
            el.checked = false;
          });
        applyAllFromDOM();
        render();
        return;
      }

      if (allName) {
        // 表示中のみ全選択
        const box = toolsRoot.querySelector(
          `[data-box="${CSS.escape(allName)}"]`
        );
        if (box) {
          box
            .querySelectorAll(
              `input[type="checkbox"][name="${CSS.escape(allName)}"]`
            )
            .forEach((el) => {
              const wrap = el.closest(".checkitem");
              const hidden = wrap && wrap.style.display === "none";
              if (!hidden) el.checked = true;
            });
        }
        applyAllFromDOM();
        render();
        return;
      }
    });

    // チェック変更で即時反映（従属候補の再計算のため render）
    toolsRoot?.addEventListener("change", (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement)) return;
      if (el.type !== "checkbox") return;

      applyAllFromDOM();
      render();
    });

    $apply.addEventListener("click", () => {
      applyAllFromDOM();
      render();
    });

    document.getElementById("fReset")?.addEventListener("click", () => {
      state.filters = {
        start: todayMinus(7),
        end: todayISO(),
        group: [],
        leader_emp_id: [],
        store_code: [],
        store_type: [],
        keyword: "",
      };
      render();
    });
  }

  function bindCSV() {
    document.querySelectorAll("[data-csv]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-csv");
        const t = document.getElementById(id);
        if (!t) return;
        downloadText(
          tableToCSV(t),
          `${id}_${todayISO()}.csv`,
          "text/csv;charset=utf-8;"
        );
      });
    });
  }

  function applyStickyHeaders(root) {
    // 表ごとに thead の複数段ヘッダにも top を積み上げて適用
    root.querySelectorAll("table").forEach((table) => {
      const thead = table.querySelector("thead");
      if (!thead) return;

      const rows = Array.from(thead.querySelectorAll("tr"));
      if (!rows.length) return;

      // リセット
      rows.forEach((tr) => {
        tr.querySelectorAll("th").forEach((th) => {
          th.style.position = "sticky";
          th.style.top = "0px";
          th.style.zIndex = "2";
        });
      });

      // 高さを積み上げて top を割り当て（重なり防止）
      let offset = 0;
      rows.forEach((tr, i) => {
        const h = tr.getBoundingClientRect().height || 0;
        tr.querySelectorAll("th").forEach((th) => {
          th.style.top = offset + "px";
          th.style.zIndex = String(10 + i);
        });
        offset += h;
      });
    });
  }

  function renderView(route) {
    if (route === "souhan") return window.Pages.souhan.render();
    if (route === "life") return window.Pages.life.render();
    if (route === "plus1") return window.Pages.plus1.render();
    if (route === "network") return window.Pages.network.render();
    if (route === "discount") return window.Pages.discount.render();
    if (route === "ranking") return window.Pages.ranking.render();
    if (route === "master") return window.Pages.master.render();
    return window.Pages.top.render();
  }

  function render() {
    const meta = ROUTES[state.route] || ROUTES.top;
    $crumb.textContent = meta.crumb;
    $pageTitle.textContent = meta.title;
    $topLink.style.display = state.route === "top" ? "none" : "inline-flex";

    const toolEnabled = state.route !== "top" && state.route !== "master";
    $pageGrid.classList.toggle("single", !toolEnabled);
    $tools.style.display = toolEnabled ? "block" : "none";
    $tools.innerHTML = toolEnabled ? renderTools(state.route) : "";
    bindTools();

    const page = renderView(state.route);
    $view.innerHTML = page.html;
    bindCSV();

    // onMount は root を渡す（ページ側で query を安全にする）
    page.onMount && page.onMount($view);

    // sticky はレイアウト確定後に適用
    requestAnimationFrame(() => applyStickyHeaders($view));
  }

  function specMemo() {
    return `
      <div class="notice">
        <h3>反映済み要件</h3>
        <ul>
          <li>画面: TOP / 総販 / ライフ / +1 / NW / 値引き / 個人ランキング / マスタ</li>
          <li>導線: 他ページ→上部「TOPへ戻る」→TOPから別ページ選択</li>
          <li>レイアウト: TOP/マスタ以外は左ツール</li>
          <li>触ると反映: マスタ編集 / ランキング / 値引きマスタ取込（localStorage）</li>
          <li>店舗名表示: 店舗名称略称マスタ（store_alias）を優先</li>
          <li>表: ヘッダはスクロールしても固定表示（複数段ヘッダ対応）</li>
          <li>検索: グループ/リーダー/店舗はチェックボックス複数選択（空=全件）</li>
          <li>検索: 店舗種別（auStyle / UQスポット）で抽出可能</li>
        </ul>
      </div>
      <div class="muted small">localStorage keys: <code>${esc(
        LS.masters
      )}</code>, <code>${esc(LS.perf)}</code>, <code>${esc(
      LS.discountMaster
    )}</code>, <code>${esc(LS.topCards)}</code>, <code>${esc(
      LS.theme
    )}</code></div>
    `;
  }

  window.App = {
    render,
    getState: () => JSON.parse(JSON.stringify(state)),
    setState: (s) => {
      Object.assign(state, s);
    },
    openModal,
    closeModal,
  };

  // init
  window.ensureSeed();
  window.Theme.initTheme();
  window.addEventListener("hashchange", () => {
    state.route = parseRoute();
    render();
  });
  render();
})();
