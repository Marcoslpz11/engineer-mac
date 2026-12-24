// Pestaña WP Content: copia un post de un sitio estático a WordPress.
//
// Flujo: plantilla del tema -> mapa de campos ACF; URL(s) estáticas -> valores;
// revisión en pantalla; exportar JSON/ZIP para el plugin engineer-content-importer.

(() => {
    let fieldMap = null;        // mapa derivado de la plantilla del single
    const cardMaps = new Map(); // ruta de plantilla -> mapa de tarjeta (cacheado)
    let templateFile = "";
    let items = [];             // posts extraídos, ya revisables

    const $ = (id) => document.getElementById(id);

    const elTemplateBtn  = $("wpcSelectTemplate");
    const elTemplatePath = $("wpcTemplatePath");
    const elSourceList   = $("wpcSourceList");
    const elAddSource    = $("wpcAddSource");
    const elPostType     = $("wpcPostType");
    const elUrls         = $("wpcUrls");
    const elExtractBtn   = $("wpcExtractBtn");
    const elExportBtn    = $("wpcExportBtn");
    const elPluginBtn    = $("wpcPluginBtn");
    const elStatus       = $("wpcStatus");
    const elPreview      = $("wpcPreview");
    const elBundle       = $("wpcBundle");

    if (!elTemplateBtn) return;   // la pestaña no está en el DOM

    elExtractBtn.disabled = true;
    elExportBtn.disabled  = true;

    // ---------- Páginas extra (一覧 / TOP / 関連...) ----------
    // Cada fila: una plantilla de tarjeta + la URL donde se usa. La misma
    // plantilla suele reutilizarse en varias páginas, por eso van por fila.
    function addSourceRow() {
        const row = document.createElement("div");
        row.className = "wpc-source-row";
        row.innerHTML = `
            <div class="wpc-source-head">
                <button class="wpc-source-template btn-secondary" type="button">${t("wpContent.sourceTemplate")}</button>
                <span class="wpc-source-path is-empty">${t("wpContent.sourceNone")}</span>
                <button class="archive-remove-btn wpc-source-remove" type="button">✕</button>
            </div>
            <input type="text" class="wpc-source-url" placeholder="${t("wpContent.sourceUrl")}">
        `;

        row.querySelector(".wpc-source-template").addEventListener("click", async () => {
            const picked = await window.electronAPI.selectFilesOrFolder("phpTemplate");
            if (!picked || !picked.length) return;

            const result = await window.electronAPI.parseWpTemplate(picked[0], { card: true });
            if (!result || result.error) {
                elStatus.textContent = t("common.error") + errMsg(result || {});
                return;
            }
            if (!result.map.cardSelector) {
                elStatus.textContent = t("wpContent.cardNoRoot");
                return;
            }

            cardMaps.set(picked[0], result.map);
            row.dataset.template = picked[0];
            const pathEl = row.querySelector(".wpc-source-path");
            pathEl.textContent = result.file;
            pathEl.title = picked[0];
            pathEl.classList.remove("is-empty");
            elStatus.textContent = `${result.file}: ${result.map.cardSelector} · ${result.map.fields.length}`;
        });

        row.querySelector(".wpc-source-remove").addEventListener("click", () => row.remove());
        elSourceList.appendChild(row);
        return row;
    }

    elAddSource.addEventListener("click", () => addSourceRow());

    // Filas completas (plantilla + URL). Las vacías se ignoran sin molestar.
    function sourceRows() {
        return [...elSourceList.querySelectorAll(".wpc-source-row")].map(row => ({
            template: row.dataset.template || "",
            url: row.querySelector(".wpc-source-url").value.trim()
        }));
    }

    const activeSources = () => sourceRows().filter(r => r.template && r.url);

    // Todos los campos conocidos: el single más las plantillas de tarjeta en uso
    function knownFields() {
        const all = fieldMap ? [...fieldMap.fields] : [];
        for (const src of activeSources()) {
            const map = cardMaps.get(src.template);
            if (map) all.push(...map.fields);
        }
        return all;
    }

    // ---------- Vista de revisión ----------

    function countValues(fields) {
        let n = 0;
        for (const v of Object.values(fields)) {
            if (Array.isArray(v)) v.forEach(row => { n += countValues(row); });
            else if (v) n++;
        }
        return n;
    }

    function renderValue(value) {
        if (Array.isArray(value)) {
            return `<ol class="wpc-rows">` + value.map(row =>
                `<li>` + Object.entries(row).map(([k, v]) =>
                    `<span class="wpc-sub"><b>${esc(k)}</b> ${esc(String(v))}</span>`
                ).join("") + `</li>`
            ).join("") + `</ol>`;
        }
        return `<span class="wpc-val">${esc(String(value)).replace(/\n/g, "<br>")}</span>`;
    }

    function esc(s) {
        return s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    }

    function renderPreview() {
        if (!items.length) { elPreview.innerHTML = ""; return; }

        elPreview.innerHTML = items.map((it, idx) => {
            const empty = Object.keys(knownFields().reduce((acc, f) => {
                if (!(f.name in it.fields)) acc[f.name] = 1;
                return acc;
            }, {}));

            return `
            <div class="wpc-item">
              <h3>${esc(it.title || "(sin título)")} <small>${esc(it.source_url)}</small></h3>
              ${it.thumbnail ? `<p class="wpc-thumb">thumbnail: ${esc(it.thumbnail)}</p>` : ""}
              <table class="wpc-table">
                ${Object.entries(it.fields).map(([k, v]) => `
                  <tr><th>${esc(k)}</th><td>${renderValue(v)}</td></tr>
                `).join("")}
              </table>
              ${empty.length ? `<p class="wpc-empty">${t("wpContent.emptyFields")} ${esc(empty.join(", "))}</p>` : ""}
            </div>`;
        }).join("");
    }

    // ---------- Eventos ----------

    elTemplateBtn.addEventListener("click", async () => {
        const picked = await window.electronAPI.selectFilesOrFolder("phpTemplate");
        if (!picked || !picked.length) return;

        const result = await window.electronAPI.parseWpTemplate(picked[0]);
        if (!result || result.error) {
            elStatus.textContent = t("common.error") + errMsg(result || {});
            return;
        }

        fieldMap = result.map;
        templateFile = picked[0];
        elTemplatePath.textContent = picked[0];

        const nRep = fieldMap.repeaters.length;
        const nSub = fieldMap.repeaters.reduce((a, r) => a + r.fields.length, 0);
        elStatus.textContent = `${t("wpContent.mapped")} ${fieldMap.fields.length} + ${nRep} repeater (${nSub})`;

        // El nombre del CPT suele ser el sufijo de single-xxx.php
        const m = /single-([\w-]+)\.php$/.exec(picked[0]);
        if (m && !elPostType.value) elPostType.value = m[1];

        elExtractBtn.disabled = false;
    });

    elExtractBtn.addEventListener("click", async () => {
        const urls = elUrls.value.split(/\s+/).map(s => s.trim()).filter(Boolean);
        const sources = activeSources();
        const partial = sourceRows().some(r => (r.template || r.url) && !(r.template && r.url));

        if (partial) { elStatus.textContent = t("wpContent.sourceIncomplete"); return; }
        if (!urls.length && !sources.length) { elStatus.textContent = t("wpContent.noUrls"); return; }

        elExtractBtn.disabled = true;
        elExportBtn.disabled = true;
        items = [];
        const failed = [];

        if (urls.length && !fieldMap) {
            elStatus.textContent = t("wpContent.noSingleTemplate");
            elExtractBtn.disabled = false;
            return;
        }

        for (let i = 0; i < urls.length; i++) {
            elStatus.textContent = `${t("wpContent.fetching")} ${i + 1}/${urls.length}`;
            const res = await window.electronAPI.fetchPage(urls[i]);
            if (!res || res.error || res.errorKey) {
                failed.push(urls[i] + " — " + errMsg(res || {}));
                continue;
            }
            try {
                const doc = new DOMParser().parseFromString(res.html, "text/html");
                items.push(WpContentExtract.extractPost(doc, fieldMap, res.finalUrl || urls[i]));
            } catch (err) {
                failed.push(urls[i] + " — " + err.message);
            }
        }

        // Páginas extra: completan los posts ya extraídos, o los crean si no hay singles.
        // El mismo post puede salir en varias (一覧 y TOP): el primero que trae un
        // valor gana, y el single manda sobre todas.
        let merged = 0;
        let fromCards = 0;
        let cardsSeen = 0;
        let unmatched = 0;

        for (const src of sources) {
            const label = src.url;
            elStatus.textContent = `${t("wpContent.fetching")} ${label}`;

            const res = await window.electronAPI.fetchPage(src.url);
            if (!res || res.error || res.errorKey) {
                failed.push(src.url + " — " + errMsg(res || {}));
                continue;
            }

            const map = cardMaps.get(src.template);
            if (!map) continue;

            const doc = new DOMParser().parseFromString(res.html, "text/html");
            const cards = WpContentExtract.extractCards(doc, map, res.finalUrl || src.url);
            cardsSeen += cards.length;

            for (const card of cards) {
                const post = card.source_url
                    ? items.find(it => it.source_url === card.source_url)
                    : null;
                if (post) {
                    if (WpContentExtract.mergeCardInto(post, card).length) merged++;
                } else if (!urls.length && card.source_url) {
                    // Sin páginas individuales: la tarjeta ES el post
                    items.push(card);
                    fromCards++;
                } else {
                    // Hay tarjeta pero su post no se pidió: no se inventa nada,
                    // pero se avisa por si faltaba una URL en la lista
                    unmatched++;
                }
            }
        }

        renderPreview();
        const total = items.reduce((a, it) => a + countValues(it.fields), 0);
        elStatus.textContent = `${t("wpContent.extracted")} ${items.length} · ${total} ${t("wpContent.values")}`
            + (cardsSeen ? ` · ${cardsSeen} ${t("wpContent.cardsFound")}` : "")
            + (merged ? ` · ${merged} ${t("wpContent.cardsMerged")}` : "")
            + (fromCards ? ` · ${fromCards} ${t("wpContent.cardsOnly")}` : "")
            + (unmatched ? ` · ${unmatched} ${t("wpContent.cardsUnmatched")}` : "")
            + (failed.length ? ` · ${failed.length} ${t("wpContent.failed")}` : "");
        if (failed.length) console.warn("WP Content:", failed);

        elExtractBtn.disabled = false;
        elExportBtn.disabled = !items.length;
    });

    elExportBtn.addEventListener("click", async () => {
        const postType = elPostType.value.trim();
        if (!postType) { elStatus.textContent = t("wpContent.noPostType"); return; }

        elStatus.textContent = t("wpContent.exporting");
        const res = await window.electronAPI.exportWpContent({
            postType,
            items,
            bundleImages: elBundle.value
        });

        if (!res) { elStatus.textContent = t("common.downloadCancelled"); return; }
        if (res.error) { elStatus.textContent = t("common.error") + errMsg(res); return; }

        elStatus.textContent = t("common.savedTo") + res.path
            + (res.bundled ? ` · ZIP (${res.images} img)` : "")
            + (res.failed && res.failed.length ? ` · ${res.failed.length} ${t("wpContent.imgFailed")}` : "");
    });

    elPluginBtn.addEventListener("click", () => window.electronAPI.openContentPluginDownload());
})();
