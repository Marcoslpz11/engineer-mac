// Deriva el mapa "selector CSS -> campo ACF" leyendo una plantilla de tema.
//
// La plantilla ya contiene el mapeo: <p class="x"><?php the_field('dept'); ?></p>
// dice que el texto de .x es el campo dept. Aquí se recorre el PHP+HTML a la vez
// manteniendo la pila de elementos abiertos y la de repeaters (have_rows), para
// saber a qué elemento y a qué repeater pertenece cada campo.

const VOID_TAGS = new Set([
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr"
]);

// Llamadas que SACAN el valor (las de dentro de un if solo comprueban)
const RE_OUT_FIELD     = /\bthe_field\s*\(\s*['"]([^'"]+)['"]/g;
const RE_OUT_SUBFIELD  = /\bthe_sub_field\s*\(\s*['"]([^'"]+)['"]/g;
const RE_ECHO_FIELD    = /\becho\s+get_field\s*\(\s*['"]([^'"]+)['"]/g;
const RE_ECHO_SUBFIELD = /\becho\s+get_sub_field\s*\(\s*['"]([^'"]+)['"]/g;
const RE_HAVE_ROWS     = /\bhave_rows\s*\(\s*['"]([^'"]+)['"]/;
const RE_TITLE         = /\bthe_title\s*\(/;
const RE_PERMALINK     = /\b(?:the_permalink|get_permalink)\s*\(/;
const RE_THUMB         = /\b(?:the_post_thumbnail|get_the_post_thumbnail_url|the_post_thumbnail_url)\s*\(/;

function classSelector(classes) {
    // La primera clase basta como ancla y es la más estable (BEM del proyecto)
    return classes.length ? "." + classes[0] : null;
}

// Elemento más interno con clase, y la ruta de clases hasta él. La ruta evita
// las colisiones: .c-label aparece en varios sitios, .p-memberMv__inner .c-label no.
function anchorFor(elemStack) {
    for (let i = elemStack.length - 1; i >= 0; i--) {
        if (elemStack[i].selector) {
            const path = elemStack.slice(0, i + 1).map(e => e.selector).filter(Boolean);
            return { ...elemStack[i], path };
        }
    }
    return null;
}

// Ruta relativa al contenedor de fila (los campos de un repeater se buscan
// dentro de cada fila, no desde la raíz del documento).
function relativeSelector(path, rowSelector) {
    if (!path || !path.length) return null;
    if (rowSelector) {
        const at = path.lastIndexOf(rowSelector);
        if (at !== -1) {
            const rest = path.slice(at + 1);
            return rest.length ? rest.join(" ") : ":scope";
        }
    }
    return path.join(" ");
}

function emptyScope(name) {
    return { name, rowSelector: null, fields: [], repeaters: [] };
}

function addField(scope, field) {
    // Un campo puede aparecer varias veces (condición + salida); vale la primera
    if (scope.fields.some(f => f.name === field.name)) return;
    scope.fields.push(field);
}

function parseTemplate(source, options = {}) {
    const root = emptyScope(null);
    root.title = null;
    root.link = null;
    root.thumbnail = null;
    root.cardSelector = null;

    const elemStack = [];        // elementos HTML abiertos
    const repeaterStack = [];    // { scope, elemDepth }
    let i = 0;

    let pendingSeparator = "";

    const scope = () => (repeaterStack.length
        ? repeaterStack[repeaterStack.length - 1].scope
        : root);

    // Registra las llamadas de un bloque PHP situado en el texto de un elemento
    // o dentro del valor de un atributo (attrCtx).
    function handlePhp(code, attrCtx, literals) {
        const current = scope();
        const inRepeater = repeaterStack.length > 0;

        // Apertura de repeater: solo el while crea contexto de fila, no el if
        const rows = code.match(RE_HAVE_ROWS);
        if (rows && /\bwhile\b/.test(code)) {
            const sc = emptyScope(rows[1]);
            current.repeaters.push(sc);
            repeaterStack.push({ scope: sc, elemDepth: elemStack.length });
            return;
        }
        if (/\bendwhile\b/.test(code) && repeaterStack.length) {
            repeaterStack.pop();
            return;
        }

        // <?php if (...) : ?> / <?php endif; ?> -> " / " es un separador, no un valor
        if (/\b(?:if|endif|else)\b/.test(code) && !/\bthe_(?:sub_)?field\b/.test(code)) {
            const sep = (literals && literals.after) || "";
            if (sep) pendingSeparator = sep;
        }

        const anchor = attrCtx
            ? { ...attrCtx.element, path: attrCtx.path }
            : anchorFor(elemStack);
        const target = attrCtx
            ? { kind: "attr", attr: attrCtx.attr }
            : { kind: "text" };
        const around = literals || {};

        const collect = (re, isSub) => {
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(code)) !== null) {
                // the_sub_field fuera de un repeater no tiene sentido; se ignora
                if (isSub && !inRepeater) continue;
                // the_field dentro de un repeater puede ser un campo del post:
                // se guarda en la raíz para no colgarlo de la fila
                const dest = (!isSub && inRepeater) ? root : current;
                const rowSel = (dest === current && repeaterStack.length)
                    ? repeaterStack[repeaterStack.length - 1].rowSelector
                    : null;
                addField(dest, {
                    name: m[1],
                    selector: anchor ? relativeSelector(anchor.path, rowSel) : null,
                    tag: anchor ? anchor.tag : null,
                    // Texto fijo que la plantilla imprime pegado al campo: hay que
                    // quitarlo del valor extraído (p.ej. <?php the_field('year') ?>年入社)
                    before: around.before || pendingSeparator || "",
                    after: around.after || "",
                    ...target
                });
            }
        };

        collect(RE_OUT_SUBFIELD, true);
        collect(RE_ECHO_SUBFIELD, true);
        collect(RE_OUT_FIELD, false);
        collect(RE_ECHO_FIELD, false);
        if (/\bthe_(?:sub_)?field\b/.test(code)) pendingSeparator = "";

        if (RE_TITLE.test(code) && !root.title && anchor) {
            root.title = { selector: relativeSelector(anchor.path, null), ...target };
        }
        if (RE_PERMALINK.test(code) && !root.link && anchor) {
            root.link = { selector: relativeSelector(anchor.path, null), ...target };
        }
        if (RE_THUMB.test(code) && !root.thumbnail) {
            root.thumbnail = anchor
                ? { selector: relativeSelector(anchor.path, null), ...target }
                : { selector: null, ...target };
        }
    }

    while (i < source.length) {
        const lt = source.indexOf("<", i);
        if (lt === -1) break;

        // Bloque PHP en el flujo de texto
        if (source.startsWith("<?", lt)) {
            const end = source.indexOf("?>", lt);
            const code = source.slice(lt + 2, end === -1 ? source.length : end);
            const after = end === -1
                ? ""
                : source.slice(end + 2, (source.indexOf("<", end + 2) + 1 || source.length + 1) - 1);
            handlePhp(code, null, {
                before: source.slice(i, lt).trim(),
                after: after.trim()
            });
            i = end === -1 ? source.length : end + 2;
            continue;
        }

        // Cierre de etiqueta
        if (source.startsWith("</", lt)) {
            const gt = source.indexOf(">", lt);
            const name = source.slice(lt + 2, gt === -1 ? source.length : gt).trim().toLowerCase();
            for (let k = elemStack.length - 1; k >= 0; k--) {
                if (elemStack[k].tag === name) { elemStack.length = k; break; }
            }
            // Al cerrar por debajo del nivel del while, el repeater termina
            while (repeaterStack.length &&
                   elemStack.length < repeaterStack[repeaterStack.length - 1].elemDepth) {
                repeaterStack.pop();
            }
            i = gt === -1 ? source.length : gt + 1;
            continue;
        }

        // Comentario HTML
        if (source.startsWith("<!--", lt)) {
            const end = source.indexOf("-->", lt);
            i = end === -1 ? source.length : end + 3;
            continue;
        }

        const tagMatch = /^<([a-zA-Z][\w:-]*)/.exec(source.slice(lt));
        if (!tagMatch) { i = lt + 1; continue; }

        // --- Interior de la etiqueta: atributos, con PHP dentro ---
        const tag = tagMatch[1].toLowerCase();
        const element = { tag, classes: [], selector: null };
        let j = lt + tagMatch[0].length;
        let selfClosing = false;
        const pendingPhp = [];   // PHP hallado antes de conocer las clases

        while (j < source.length) {
            const ch = source[j];
            if (ch === ">") { j++; break; }
            if (ch === "/" && source[j + 1] === ">") { selfClosing = true; j += 2; break; }
            if (/\s/.test(ch)) { j++; continue; }

            if (source.startsWith("<?", j)) {       // PHP suelto entre atributos
                const end = source.indexOf("?>", j);
                pendingPhp.push({ code: source.slice(j + 2, end === -1 ? source.length : end), attr: null });
                j = end === -1 ? source.length : end + 2;
                continue;
            }

            const attrMatch = /^([^\s=/>]+)\s*(=\s*)?/.exec(source.slice(j));
            if (!attrMatch) { j++; continue; }
            const attrName = attrMatch[1].toLowerCase();
            j += attrMatch[0].length;

            if (!attrMatch[2]) continue;            // atributo sin valor

            const quote = source[j];
            let value = "";
            if (quote === '"' || quote === "'") {
                j++;
                const close = source.indexOf(quote, j);
                value = source.slice(j, close === -1 ? source.length : close);
                j = close === -1 ? source.length : close + 1;
            } else {
                const m = /^[^\s>]*/.exec(source.slice(j));
                value = m[0];
                j += value.length;
            }

            if (attrName === "class") {
                element.classes = value
                    .replace(/<\?[\s\S]*?\?>/g, " ")   // clases generadas por PHP: fuera
                    .split(/\s+/)
                    .filter(c => c && !c.startsWith("--"));
                element.selector = classSelector(element.classes);
            }

            // PHP dentro del valor del atributo (src, href, style...)
            const re = /<\?(?:php|=)?([\s\S]*?)\?>/g;
            let m;
            while ((m = re.exec(value)) !== null) {
                pendingPhp.push({ code: m[1], attr: attrName });
            }
        }

        // La clase ya se conoce: el elemento es ancla válida para su propio PHP
        if (!element.selector && tag === "img") element.selector = "img";
        // En una tarjeta (card-*.php) el primer elemento con clase es el contenedor
        // que se repite en el archive: todo lo demás cuelga de él.
        if (options.card && !root.cardSelector && !elemStack.length && element.selector) {
            root.cardSelector = element.selector;
        }
        elemStack.push(element);

        // Primer elemento dentro del while = contenedor de fila del repeater
        for (const ctx of repeaterStack) {
            if (!ctx.rowSelector && elemStack.length > ctx.elemDepth && element.selector) {
                ctx.rowSelector = element.selector;
                ctx.scope.rowSelector = element.selector;
            }
        }

        const elemPath = elemStack.map(e => e.selector).filter(Boolean);
        for (const p of pendingPhp) {
            handlePhp(p.code, p.attr ? { attr: p.attr, element, path: elemPath } : null, null);
        }

        if (selfClosing || VOID_TAGS.has(tag)) elemStack.pop();
        i = j;
    }

    markSplitGroups(root);
    if (options.card && root.cardSelector) rebaseToCard(root);
    return root;
}

// Deja los selectores relativos al contenedor de la tarjeta, para poder
// buscarlos dentro de cada tarjeta del archive.
function rebaseToCard(root) {
    const prefix = root.cardSelector;
    const strip = (sel) => {
        if (!sel) return sel;
        if (sel === prefix) return ":scope";
        return sel.startsWith(prefix + " ") ? sel.slice(prefix.length + 1) : sel;
    };
    for (const f of root.fields) f.selector = strip(f.selector);
    for (const key of ["title", "link", "thumbnail"]) {
        if (root[key]) root[key].selector = strip(root[key].selector);
    }
    for (const r of root.repeaters) r.rowSelector = strip(r.rowSelector);
}

// Dos campos en el mismo elemento (p.ej. department y job dentro de
// .p-memberMv__dept, separados por " / ") no se pueden leer por separado:
// se marcan como grupo para partir el texto por el separador al extraer.
function markSplitGroups(scope) {
    const groups = new Map();
    for (const f of scope.fields) {
        if (f.kind !== "text" || !f.selector) continue;
        if (!groups.has(f.selector)) groups.set(f.selector, []);
        groups.get(f.selector).push(f);
    }
    for (const list of groups.values()) {
        if (list.length < 2) continue;
        const separator = list.slice(1).map(f => f.before).find(Boolean) || "";
        list.forEach((f, idx) => {
            f.split = { index: idx, count: list.length, separator };
        });
    }
    for (const r of scope.repeaters) markSplitGroups(r);
}

module.exports = { parseTemplate };
