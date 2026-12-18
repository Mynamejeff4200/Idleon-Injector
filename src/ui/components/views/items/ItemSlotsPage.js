/**
 * Item Slots Page
 * Shared slot grid and slot editor for the Inventory and Storage views.
 *
 * Slot arrays pair an item-ID list with a parallel quantity list:
 *   InventoryOrder[i] / ItemQuantity[i]  (character inventory)
 *   ChestOrder[i]     / ChestQuantity[i] (account storage)
 * "Blank" marks an empty slot; IDs starting with "Locked" mark unpurchased slots.
 * Display names come from ItemDefinitionsGET[id].displayName. The game treats
 * items whose typeGen starts with "a" as equipment, which never stacks.
 * Icons are read from the running game through itemIconCache.js.
 */

import van from "../../../vendor/van-1.6.0.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formatNumber, parseNumber } from "../../../utils/numberFormat.js";
import { NumberInput, getNumberInputLiveRaw, setNumberInputValue } from "../../NumberInput.js";
import { SearchBar } from "../../SearchBar.js";
import {
    cleanName,
    largeFormatter,
    largeParser,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../account/accountShared.js";
import { AccountSection } from "../account/components/AccountSection.js";
import { ActionButton } from "../account/components/ActionButton.js";
import { ItemIcon, ensureItemIcons } from "./itemIconCache.js";

const { button, div, span } = van.tags;

export const BLANK_ITEM = "Blank";
const isLockedSlot = (id) => id.startsWith("Locked");
export const isEquipmentDef = (def) => String(def?.typeGen ?? "").startsWith("a");

/**
 * Resolve parallel order/quantity arrays into display slots.
 * @returns {Promise<Array<{index:number, kind:"item"|"empty"|"locked", id?:string, name?:string, count?:number, equipment?:boolean}>>}
 */
export const readItemSlots = async (rawOrder, rawQuantity) => {
    const order = toIndexedArray(rawOrder);
    const quantity = toIndexedArray(rawQuantity);
    if (!order.length) throw new Error("No item slots were returned. Enter the game and refresh.");

    const itemIds = [
        ...new Set(order.filter((id) => typeof id === "string" && id !== BLANK_ITEM && !isLockedSlot(id))),
    ];
    const defs = itemIds.length
        ? await readGgaEntries("ItemDefinitionsGET.h", itemIds, ["displayName", "typeGen"])
        : {};
    void ensureItemIcons(itemIds);

    return order.map((id, index) => {
        if (typeof id !== "string" || id === BLANK_ITEM) return { index, kind: "empty" };
        if (isLockedSlot(id)) return { index, kind: "locked" };
        const count = Number(quantity[index]);
        return {
            index,
            kind: "item",
            id,
            name: cleanName(defs[id]?.displayName, id),
            count: Number.isFinite(count) ? count : 0,
            equipment: isEquipmentDef(defs[id]),
        };
    });
};

const slotContent = (slot) => [
    ItemIcon(slot.kind === "item" ? slot.id : null),
    span(
        { class: "item-slot__text" },
        span({ class: "item-slot__index" }, `#${slot.index + 1}`),
        span(
            { class: "item-slot__name" },
            slot.kind === "item" ? slot.name : slot.kind === "locked" ? "Locked" : "Empty"
        ),
        slot.kind === "item" ? span({ class: "item-slot__count" }, `x${formatNumber(slot.count)}`) : null
    ),
];

/**
 * Editor for the selected slot: set a stack's count or clear the slot.
 *
 * `editor.paths()` returns `{ order, quantity }` gga paths, or null when the
 * slots cannot be edited (with `editor.readOnlyReason()` explaining why).
 * `editor.guard()` runs before every write and throws if the context changed.
 */
const SlotEditor = ({ slots, selectedIndex, editor }) => {
    const countState = van.state("");
    const message = van.state("");
    const countWrite = useWriteStatus();
    const clearWrite = useWriteStatus();

    const selectedSlot = () => slots.val.find((slot) => slot.index === selectedIndex.val && slot.kind === "item");
    const writable = () => Boolean(selectedSlot()) && editor.paths() !== null;

    van.derive(() => {
        const slot = selectedSlot();
        setNumberInputValue(countState, slot ? String(slot.count) : "");
    });

    const checkSlot = async (slot) => {
        await editor.guard();
        const paths = editor.paths();
        if (!paths) throw new Error(editor.readOnlyReason());
        if ((await gga(`${paths.order}[${slot.index}]`)) !== slot.id) {
            throw new Error("This slot changed in-game. Refresh and try again.");
        }
        return paths;
    };

    const fail = (error) => {
        message.val = error.message;
    };

    const setCount = () =>
        countWrite.run(
            async () => {
                message.val = "";
                const slot = selectedSlot();
                if (!slot) return { cancelled: true };
                const next = parseNumber(String(getNumberInputLiveRaw(countState) ?? countState.val));
                if (!Number.isFinite(next) || next < 1) throw new Error("Enter a count of 1 or more.");
                const count = Math.round(next);
                if (count === slot.count) return { cancelled: true };
                const paths = await checkSlot(slot);
                await writeVerified(`${paths.quantity}[${slot.index}]`, count);
                await editor.reload();
                return count;
            },
            { onError: fail }
        );

    const clearSlot = () =>
        clearWrite.run(
            async () => {
                message.val = "";
                const slot = selectedSlot();
                if (!slot) return { cancelled: true };
                const paths = await checkSlot(slot);
                await writeManyVerified([
                    { path: `${paths.order}[${slot.index}]`, value: BLANK_ITEM },
                    { path: `${paths.quantity}[${slot.index}]`, value: 0 },
                ]);
                await editor.reload();
                return true;
            },
            { onError: fail }
        );

    return AccountSection({
        title: "SELECTED SLOT",
        note: () => {
            const slot = selectedSlot();
            if (!slot) return "Click an item slot below to edit it.";
            return `#${slot.index + 1} · ${slot.name} (${slot.id})`;
        },
        body: div(
            { class: "item-slot-editor" },
            div(
                { class: "item-slot-editor__controls" },
                NumberInput({
                    value: countState,
                    formatter: largeFormatter,
                    parser: largeParser,
                    disabled: () => !writable() || Boolean(selectedSlot()?.equipment),
                    "aria-label": "Item count",
                }),
                ActionButton({
                    label: "SET COUNT",
                    status: countWrite.status,
                    disabled: () => !writable() || Boolean(selectedSlot()?.equipment),
                    onClick: setCount,
                }),
                ActionButton({
                    label: "CLEAR SLOT",
                    variant: "danger",
                    status: clearWrite.status,
                    disabled: () => !writable(),
                    onClick: clearSlot,
                })
            ),
            div({ class: "item-slot-editor__hint" }, () => {
                if (editor.paths() === null) return editor.readOnlyReason();
                if (selectedSlot()?.equipment) return "Equipment does not stack, so only clearing is available.";
                return "Counts accept shorthand such as 2.5k, 10m or 1b.";
            }),
            div({ class: "write-status", role: "status", "aria-live": "polite" }, message)
        ),
    });
};

/**
 * Body for a slot grid: a filter box, an optional slot editor and the slot cards.
 * @param {{ title: string, slots: import('../../../vendor/van-1.6.0.js').State<Array>, emptyText: string, editor?: object, extra?: any }} opts
 */
export const ItemSlotsBody = ({ title, slots, emptyText, editor = null, extra = null }) => {
    const query = van.state("");
    const selectedIndex = van.state(null);

    const matches = (slot) => {
        const needle = query.val.toLowerCase();
        if (!needle) return true;
        return (
            slot.kind === "item" && (slot.name.toLowerCase().includes(needle) || slot.id.toLowerCase().includes(needle))
        );
    };

    const SlotCard = (slot) => {
        const base = `item-slot${slot.kind === "item" ? "" : ` item-slot--${slot.kind}`}`;
        const title = slot.kind === "item" ? `${slot.name} (${slot.id})\n${slot.count.toLocaleString("en-US")}` : "";
        if (!editor || slot.kind !== "item") return div({ class: base, title }, ...slotContent(slot));
        return button(
            {
                type: "button",
                class: () => `${base} item-slot--selectable${selectedIndex.val === slot.index ? " is-selected" : ""}`,
                "aria-pressed": () => String(selectedIndex.val === slot.index),
                title,
                onclick: () => (selectedIndex.val = slot.index),
            },
            ...slotContent(slot)
        );
    };

    return div(
        { class: "scrollable-panel content-stack" },
        extra,
        div(
            { class: "item-slots-search" },
            SearchBar({
                placeholder: "FILTER BY ITEM NAME OR ID",
                value: query,
                debounceMs: 0,
                onInput: (value) => (query.val = value),
            })
        ),
        editor ? SlotEditor({ slots, selectedIndex, editor }) : null,
        AccountSection({
            title,
            note: () => {
                const all = slots.val;
                const used = all.filter((slot) => slot.kind === "item").length;
                const locked = all.filter((slot) => slot.kind === "locked").length;
                const lockedLabel = locked ? ` · ${locked} LOCKED` : "";
                return `${used} / ${all.length - locked} SLOTS USED${lockedLabel}`;
            },
            body: () => {
                const visible = slots.val.filter(matches);
                if (!visible.length) {
                    return div({ class: "tab-empty" }, query.val ? "No items match the filter." : emptyText);
                }
                return div({ class: "item-slots-grid" }, ...visible.map(SlotCard));
            },
        })
    );
};
