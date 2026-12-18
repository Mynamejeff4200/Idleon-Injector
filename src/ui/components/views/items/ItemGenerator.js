/**
 * Item Generator
 * Pick any item and spawn it. "Drop" runs the existing `drop <id> <amount>`
 * cheat, which spawns the item at the active character through the game's own
 * drop code (equipment gets rolled stats). Views may add a direct action such as
 * adding a stackable item into storage.
 *
 * The item list reuses the cheat suggestions of category "drop".
 */

import van from "../../../vendor/van-1.6.0.js";
import { executeCheatAction, fetchCheatsData } from "../../../services/api.js";
import { parseNumber } from "../../../utils/numberFormat.js";
import { NumberInput, getNumberInputLiveRaw } from "../../NumberInput.js";
import { SearchBar } from "../../SearchBar.js";
import { largeFormatter, largeParser, useWriteStatus } from "../account/accountShared.js";
import { AccountSection } from "../account/components/AccountSection.js";
import { ActionButton } from "../account/components/ActionButton.js";
import { ItemIcon, ensureItemIcons } from "./itemIconCache.js";

const { button, div, span } = van.tags;

const MAX_RESULTS = 40;

/**
 * @param {{ directAction?: { label: string, tooltip?: string, run: (item: {id:string,name:string}, amount: number) => Promise<string> } }} [opts]
 */
export const ItemGenerator = ({ directAction = null } = {}) => {
    const items = van.state([]);
    const query = van.state("");
    const selected = van.state(null);
    const amount = van.state("1");
    const message = van.state("");
    const listError = van.state("");
    const dropWrite = useWriteStatus();
    const directWrite = useWriteStatus();

    const loadItems = async () => {
        try {
            const cheats = await fetchCheatsData();
            items.val = (cheats || [])
                .filter((entry) => entry.category === "drop" && entry.value.startsWith("drop "))
                .map((entry) => ({ id: entry.value.slice(5), name: entry.message }));
            listError.val = items.val.length ? "" : "No items were returned. Enter the game and reopen this tab.";
        } catch (error) {
            listError.val = `Item list failed to load: ${error.message}`;
        }
    };

    const readAmount = () => {
        const next = parseNumber(String(getNumberInputLiveRaw(amount) ?? amount.val));
        if (!Number.isFinite(next) || next < 1) throw new Error("Enter an amount of 1 or more.");
        return Math.round(next);
    };

    const runAction = (status, task) =>
        status.run(
            async () => {
                message.val = "";
                const item = selected.val;
                if (!item) throw new Error("Pick an item first.");
                message.val = await task(item, readAmount());
                return true;
            },
            { onError: (error) => (message.val = error.message) }
        );

    const drop = () =>
        runAction(dropWrite, async (item, count) => {
            const result = await executeCheatAction(`drop ${item.id} ${count}`);
            return result?.result || `Dropped ${item.name} x${count}`;
        });

    const matches = () => {
        const needle = query.val.toLowerCase();
        if (!needle) return [];
        return items.val
            .filter((item) => item.name.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle))
            .slice(0, MAX_RESULTS);
    };

    loadItems();

    return AccountSection({
        title: "ITEM GENERATOR",
        note: () => (selected.val ? `${selected.val.name} (${selected.val.id})` : "Search for an item to spawn."),
        body: div(
            { class: "item-generator" },
            div(
                { class: "item-slots-search" },
                SearchBar({
                    placeholder: "SEARCH ALL ITEMS BY NAME OR ID",
                    value: query,
                    debounceMs: 150,
                    onInput: (value) => (query.val = value),
                })
            ),
            () => {
                if (listError.val) return div({ class: "tab-empty" }, listError.val);
                if (!query.val) return div();
                const found = matches();
                if (!found.length) return div({ class: "tab-empty" }, "No items match the search.");
                void ensureItemIcons(found.map((item) => item.id));
                return div(
                    { class: "item-generator__results" },
                    ...found.map((item) =>
                        button(
                            {
                                type: "button",
                                class: () =>
                                    `item-generator__result${selected.val?.id === item.id ? " is-selected" : ""}`,
                                "aria-pressed": () => String(selected.val?.id === item.id),
                                onclick: () => (selected.val = item),
                            },
                            ItemIcon(item.id),
                            span(
                                { class: "item-slot__text" },
                                span({ class: "item-slot__name" }, item.name),
                                span({ class: "item-slot__index" }, item.id)
                            )
                        )
                    )
                );
            },
            div(
                { class: "item-slot-editor__controls" },
                NumberInput({
                    value: amount,
                    formatter: largeFormatter,
                    parser: largeParser,
                    "aria-label": "Amount",
                }),
                ActionButton({
                    label: "DROP ON CHARACTER",
                    status: dropWrite.status,
                    disabled: () => !selected.val,
                    tooltip: "Spawns the item at your active character's feet, like killing a monster that drops it.",
                    onClick: drop,
                }),
                directAction
                    ? ActionButton({
                          label: directAction.label,
                          status: directWrite.status,
                          disabled: () => !selected.val,
                          tooltip: directAction.tooltip ?? null,
                          onClick: () => runAction(directWrite, directAction.run),
                      })
                    : null
            ),
            div({ class: "write-status", role: "status", "aria-live": "polite" }, message)
        ),
    });
};
