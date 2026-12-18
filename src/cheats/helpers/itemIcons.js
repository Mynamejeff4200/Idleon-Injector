/**
 * Item Icons Helper
 *
 * Renders item icons to PNG data URLs for the web UI. The game loads each icon
 * as the packed asset "assets/data/<itemId>.png" (Script.getExternalImage),
 * the same image its inventory and storage menus draw.
 */

import { behavior, itemDefs } from "../core/globals.js";

const ICON_SIZE = 72;
const MAX_IDS_PER_CALL = 1000;
const iconCache = new Map();
let canvas = null;

function renderIcon(id) {
    if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.width = ICON_SIZE;
        canvas.height = ICON_SIZE;
    }
    const buffer = behavior.getExternalImage(`${id}.png`).image.buffer;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
    ctx.drawImage(buffer.__srcCanvas || buffer.__srcImage, 0, 0, ICON_SIZE, ICON_SIZE);
    return canvas.toDataURL("image/png");
}

/**
 * @param {string[]} ids - Item IDs
 * @returns {Record<string, string|null>} Data URL per ID, or null when the item has no icon
 */
export function getItemIcons(ids) {
    const icons = {};
    for (const id of ids.slice(0, MAX_IDS_PER_CALL)) {
        if (typeof id !== "string" || !itemDefs[id]) continue;
        if (!iconCache.has(id)) {
            let url = null;
            try {
                url = renderIcon(id);
            } catch {
                // Some item definitions have no icon asset; the UI shows a placeholder.
            }
            iconCache.set(id, url);
        }
        icons[id] = iconCache.get(id);
    }
    return icons;
}
