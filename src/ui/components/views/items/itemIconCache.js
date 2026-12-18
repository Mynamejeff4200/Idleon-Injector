/**
 * Item Icon Cache
 * Shared cache of item icon data URLs read from the running game, so the
 * Inventory, Storage and generator views each request an icon only once.
 */

import van from "../../../vendor/van-1.6.0.js";
import { fetchItemIcons } from "../../../services/api.js";

const { img, span } = van.tags;

const icons = new Map();
const pending = new Set();
const version = van.state(0);

/** Request icons for any IDs not cached yet; failures leave placeholders. */
export const ensureItemIcons = async (ids) => {
    const missing = [...new Set(ids)].filter((id) => !icons.has(id) && !pending.has(id));
    if (!missing.length) return;
    missing.forEach((id) => pending.add(id));
    try {
        const result = await fetchItemIcons(missing);
        missing.forEach((id) => icons.set(id, result[id] ?? null));
        version.val++;
    } catch (error) {
        console.error("[item-icons] Icon read failed:", error);
    } finally {
        missing.forEach((id) => pending.delete(id));
    }
};

/** Icon element for an item; shows a placeholder until (or unless) the icon loads. */
export const ItemIcon = (id) => () => {
    version.val;
    const url = id ? icons.get(id) : null;
    return url
        ? img({ class: "item-icon", src: url, alt: "", draggable: "false" })
        : span({ class: "item-icon item-icon--placeholder", "aria-hidden": "true" });
};
