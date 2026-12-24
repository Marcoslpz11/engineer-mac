// Exporta el contenido extraído de un sitio estático al archivo que come el
// plugin engineer-content-importer: JSON a secas, o ZIP con las imágenes dentro
// cuando el servidor de WordPress no va a poder descargarlas por HTTP.

const fs   = require("fs");
const path = require("path");
const zlib = require("zlib");

const EXPORT_VERSION = 1;

// --- ZIP mínimo, solo "stored" (las imágenes ya vienen comprimidas) ---
const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c;
    }
    return t;
})();

function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
}

function zipStore(entries) {
    const chunks = [];
    const central = [];
    let offset = 0;

    for (const { name, data } of entries) {
        const nameBuf = Buffer.from(name, "utf8");
        const crc = crc32(data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);           // versión necesaria
        local.writeUInt16LE(0x0800, 6);       // nombres en UTF-8
        local.writeUInt16LE(0, 8);            // método: stored
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        chunks.push(local, nameBuf, data);

        const dir = Buffer.alloc(46);
        dir.writeUInt32LE(0x02014b50, 0);
        dir.writeUInt16LE(20, 4);
        dir.writeUInt16LE(20, 6);
        dir.writeUInt16LE(0x0800, 8);
        dir.writeUInt16LE(0, 10);
        dir.writeUInt32LE(crc, 16);
        dir.writeUInt32LE(data.length, 20);
        dir.writeUInt32LE(data.length, 24);
        dir.writeUInt16LE(nameBuf.length, 28);
        dir.writeUInt32LE(offset, 42);
        central.push(dir, nameBuf);

        offset += local.length + nameBuf.length + data.length;
    }

    const centralBuf = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralBuf.length, 12);
    end.writeUInt32LE(offset, 16);

    return Buffer.concat([...chunks, centralBuf, end]);
}

// --- Descarga ---
async function fetchPage(url) {
    const res = await fetch(url, { redirect: "follow" });
    if (!res.ok) return { errorKey: "wpContent.errorFetch", errorParams: { code: res.status } };
    return { html: await res.text(), finalUrl: res.url };
}

async function fetchImage(url) {
    const res = await fetch(url, { redirect: "follow" });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return Buffer.from(await res.arrayBuffer());
}

// ¿Puede el servidor de WordPress alcanzar estas imágenes? Si el origen es
// localhost o una IP privada, no: hay que empaquetarlas.
function isReachablePublicly(url) {
    try {
        const u = new URL(url);
        if (u.protocol === "file:") return false;
        const h = u.hostname;
        if (h === "localhost" || h.endsWith(".local") || h.endsWith(".test")) return false;
        if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return false;
        if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
        return true;
    } catch {
        return false;
    }
}

// Recorre los items y devuelve todas las URLs de imagen que contienen
function collectImageUrls(items) {
    const urls = new Set();
    const walk = (fields) => {
        for (const v of Object.values(fields || {})) {
            if (typeof v === "string") {
                if (/^https?:\/\/.*\.(jpe?g|png|gif|webp|svg)(\?|$)/i.test(v)) urls.add(v);
            } else if (Array.isArray(v)) {
                v.forEach(row => walk(row));
            }
        }
    };
    for (const it of items) {
        if (it.thumbnail) urls.add(it.thumbnail);
        walk(it.fields);
    }
    return [...urls];
}

/**
 * @param {object}  opts
 * @param {string}  opts.postType     slug del CPT destino
 * @param {Array}   opts.items        [{ source_url, title, thumbnail, fields }]
 * @param {string}  opts.destPath     archivo de salida (.json o .zip)
 * @param {string}  opts.bundleImages "auto" | "always" | "never"
 */
async function exportContent({ postType, items, destPath, bundleImages = "auto" }) {
    const imageUrls = collectImageUrls(items);

    let bundle = bundleImages === "always";
    if (bundleImages === "auto") {
        bundle = imageUrls.length > 0 && imageUrls.some(u => !isReachablePublicly(u));
    }

    const payload = {
        format: "engineer-wp-content",
        version: EXPORT_VERSION,
        post_type: postType,
        images: bundle ? "bundled" : "url",
        items
    };

    if (!bundle) {
        await fs.promises.writeFile(destPath, JSON.stringify(payload, null, 2), "utf-8");
        return { success: true, path: destPath, bundled: false, images: imageUrls.length };
    }

    // ZIP: content.json + images/<nombre>, y el JSON apunta a las rutas locales
    const nameFor = new Map();
    const used = new Set();
    for (const url of imageUrls) {
        let base = decodeURIComponent(path.basename(new URL(url, "http://x").pathname)) || "image";
        // Solo se quitan los caracteres que no valen en una ruta: \w es ASCII,
        // y con él un nombre en japonés se convertiría en guiones bajos.
        base = base.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim() || "image";
        let name = base, n = 2;
        while (used.has(name)) {
            const ext = path.extname(base);
            name = path.basename(base, ext) + "-" + n++ + ext;
        }
        used.add(name);
        nameFor.set(url, "images/" + name);
    }

    const entries = [];
    const failed = [];
    for (const url of imageUrls) {
        try {
            entries.push({ name: nameFor.get(url), data: await fetchImage(url) });
        } catch (err) {
            failed.push(url);
            nameFor.delete(url);
        }
    }

    // Reescribe las URLs por la ruta dentro del ZIP
    const remap = (value) => (typeof value === "string" && nameFor.has(value))
        ? nameFor.get(value)
        : value;
    for (const it of payload.items) {
        if (it.thumbnail) it.thumbnail = remap(it.thumbnail);
        const walk = (fields) => {
            for (const [k, v] of Object.entries(fields || {})) {
                if (typeof v === "string") fields[k] = remap(v);
                else if (Array.isArray(v)) v.forEach(row => walk(row));
            }
        };
        walk(it.fields);
    }

    entries.unshift({
        name: "content.json",
        data: Buffer.from(JSON.stringify(payload, null, 2), "utf8")
    });

    await fs.promises.writeFile(destPath, zipStore(entries));
    return {
        success: true,
        path: destPath,
        bundled: true,
        images: entries.length - 1,
        failed
    };
}

module.exports = { exportContent, fetchPage, EXPORT_VERSION };
