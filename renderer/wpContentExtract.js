// Extracción pura: aplica el mapa de campos a un Document ya parseado.
// Se carga como <script> en el renderer (window.WpContentExtract) y también se
// puede requerir desde Node para poder probarlo fuera de la app.

(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.WpContentExtract = api;
})(typeof self !== "undefined" ? self : this, function () {

// Quita el texto fijo que la plantilla imprime pegado al campo
function stripLiterals(text, field) {
    let out = text;
    if (field.before && out.startsWith(field.before)) out = out.slice(field.before.length);
    if (field.after && out.endsWith(field.after)) out = out.slice(0, -field.after.length);
    return out.trim();
}

// Varios campos en el mismo elemento: se parte por el separador literal
function applySplit(text, field) {
    if (!field.split || !field.split.separator) return text;
    const { index, count, separator } = field.split;
    let parts = text.split(separator);

    // El separador solo se imprime cuando ambos campos tienen valor: si falta,
    // el texto es del primer campo del grupo y el resto quedan vacíos.
    // Si aparece de más (un valor que ya contenía el separador), el sobrante
    // se devuelve al último campo en vez de descolocar el reparto.
    if (parts.length > count) {
        parts = [
            ...parts.slice(0, count - 1),
            parts.slice(count - 1).join(separator)
        ];
    }
    return (parts[index] || "").trim();
}

function readValue(root, field, baseUrl) {
    if (!field.selector) return "";
    const node = field.selector === ":scope" ? root : root.querySelector(field.selector);
    if (!node) return "";

    if (field.kind === "attr") {
        const raw = node.getAttribute(field.attr) || "";
        return raw ? new URL(raw, baseUrl).href : "";
    }

    // innerText no existe en un documento parseado: se normaliza a mano,
    // conservando los saltos que ACF convierte luego en <br>
    let text = node.innerHTML
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/[ \t]+/g, " ")
        .split("\n").map(l => l.trim()).join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    text = stripLiterals(text, field);
    text = applySplit(text, field);
    return text;
}

function extractScope(root, scope, baseUrl) {
    const out = {};
    for (const f of scope.fields) {
        const v = readValue(root, f, baseUrl);
        if (v) out[f.name] = v;
    }
    for (const rep of scope.repeaters) {
        if (!rep.rowSelector) continue;
        const rows = [...root.querySelectorAll(rep.rowSelector)]
            .map(row => extractScope(row, rep, baseUrl))
            .filter(r => Object.keys(r).length);
        if (rows.length) out[rep.name] = rows;
    }
    return out;
}

// La imagen destacada se imprime como <img> dentro del elemento anclado
function readThumbnail(root, spec, baseUrl) {
    if (!spec || !spec.selector) return "";
    const holder = spec.selector === ":scope" ? root : root.querySelector(spec.selector);
    if (!holder) return "";
    const img = holder.matches("img") ? holder : holder.querySelector("img");
    const src = img && img.getAttribute("src");
    return src ? new URL(src, baseUrl).href : "";
}

function readLink(root, spec, baseUrl) {
    if (spec) {
        const v = readValue(root, { ...spec, before: "", after: "" }, baseUrl);
        if (v) return v;
    }
    const a = root.matches && root.matches("a[href]") ? root : root.querySelector("a[href]");
    const href = a && a.getAttribute("href");
    return href ? new URL(href, baseUrl).href : "";
}

// Tarjetas de un archive: una por post. El enlace de cada tarjeta es lo que
// permite casarla con el post extraído de su página individual.
function extractCards(doc, cardMap, baseUrl) {
    if (!cardMap.cardSelector) return [];
    return [...doc.querySelectorAll(cardMap.cardSelector)].map(card => ({
        source_url: readLink(card, cardMap.link, baseUrl),
        title: cardMap.title
            ? readValue(card, { ...cardMap.title, before: "", after: "" }, baseUrl)
            : "",
        thumbnail: readThumbnail(card, cardMap.thumbnail, baseUrl) || null,
        fields: extractScope(card, cardMap, baseUrl)
    }));
}

// Completa un post con lo que solo aparece en su tarjeta. El single manda:
// si el campo ya traía valor de la página individual, no se pisa.
function mergeCardInto(post, card) {
    const added = [];
    if (!post.title && card.title) post.title = card.title;
    if (!post.thumbnail && card.thumbnail) post.thumbnail = card.thumbnail;
    for (const [k, v] of Object.entries(card.fields || {})) {
        if (post.fields[k] === undefined || post.fields[k] === "") {
            post.fields[k] = v;
            added.push(k);
        }
    }
    return added;
}

// doc: Document ya parseado (el renderer usa DOMParser; el test, el del arnés)
function extractPost(doc, fieldMap, url) {

    const title = fieldMap.title
        ? readValue(doc, { ...fieldMap.title, before: "", after: "" }, url)
        : (doc.querySelector("title")?.textContent || "").trim();

    const thumbnail = readThumbnail(doc, fieldMap.thumbnail, url);

    return {
        source_url: url,
        title,
        thumbnail: thumbnail || null,
        fields: extractScope(doc, fieldMap, url)
    };
}


    return { extractPost, extractCards, mergeCardInto, extractScope, readValue, readThumbnail, readLink, stripLiterals, applySplit };
});
