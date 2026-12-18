/**
 * Inventory View
 * A character's inventory slots. The active character's slots can be edited;
 * other characters show their last saved state and are read-only.
 *
 * Active character: gga.InventoryOrder / gga.ItemQuantity
 * Other characters: gga.PlayerDATABASE[name].InventoryOrder / .ItemQuantity (last saved state)
 */

import van from "../../vendor/van-1.6.0.js";
import { gga, readGgaEntries } from "../../services/api.js";
import { VIEWS } from "../../state/constants.js";
import { toIndexedArray } from "../../utils/index.js";
import { useAccountLoad } from "./account/accountLoadPolicy.js";
import { unwrapH } from "./account/accountShared.js";
import { RefreshButton } from "./account/components/AccountPageChrome.js";
import { createCharacterSelector } from "./account/components/CharacterSelector.js";
import { PersistentAccountListPage } from "./account/components/PersistentAccountListPage.js";
import { ItemGenerator } from "./items/ItemGenerator.js";
import { ItemSlotsBody, readItemSlots } from "./items/ItemSlotsPage.js";

const { div } = van.tags;

export const Inventory = () => {
    const { loading, error, run } = useAccountLoad({ label: "Inventory" });
    const selected = van.state("");
    const current = van.state("");
    const slots = van.state([]);

    const characterSelector = createCharacterSelector({
        id: "inventory-character",
        selected,
        disabled: () => loading.val,
        onChange: (event) => {
            selected.val = event.target.value;
            load();
        },
        info: () => {
            if (!current.val) return "NO CHARACTER LOGGED IN. Showing saved inventories; log into a character to edit.";
            return selected.val === current.val
                ? "ACTIVE CHARACTER"
                : "SAVED CHARACTER. Shows the inventory from when you last played this character.";
        },
    });

    const load = () =>
        run(async () => {
            const [active, rawNames] = await Promise.all([gga("UserInfo[0]"), gga("GetPlayersUsernames")]);
            const names = toIndexedArray(rawNames).filter((name) => typeof name === "string" && name.length > 0);
            if (!names.length) throw new Error("No characters found. Enter the game and refresh.");
            // On the character select screen no character is active; saved inventories stay readable.
            const activeName = names.includes(active) ? active : "";
            if (!names.includes(selected.val)) selected.val = activeName || names[0];
            const name = selected.val;

            let order;
            let quantity;
            if (name === activeName) {
                [order, quantity] = await Promise.all([gga("InventoryOrder"), gga("ItemQuantity")]);
            } else {
                const entries = await readGgaEntries("PlayerDATABASE.h", [name], ["InventoryOrder", "ItemQuantity"]);
                ({ InventoryOrder: order, ItemQuantity: quantity } = unwrapH(entries[name]) ?? {});
            }

            const nextSlots = await readItemSlots(order, quantity);
            current.val = activeName;
            characterSelector.setCharacters(names);
            slots.val = nextSlots;
        });

    const editor = {
        paths: () =>
            current.val && selected.val === current.val ? { order: "InventoryOrder", quantity: "ItemQuantity" } : null,
        readOnlyReason: () =>
            current.val
                ? "Saved characters are read-only. Switch to this character in-game to edit their inventory."
                : "No character is logged in. Log into this character in-game to edit their inventory.",
        guard: async () => {
            if ((await gga("UserInfo[0]")) !== current.val) {
                throw new Error("The active character changed. Refresh and try again.");
            }
        },
        reload: load,
    };

    load();

    return div(
        { id: VIEWS.INVENTORY.id, class: "tab-pane" },
        PersistentAccountListPage({
            title: "INVENTORY",
            description: "Browse and edit a character's inventory, or generate new items.",
            actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
            state: { loading, error },
            loadingText: "READING INVENTORY",
            errorTitle: "INVENTORY READ FAILED",
            body: div(
                { class: "item-slots-page" },
                div({ class: "item-slots-page__selector" }, characterSelector.node),
                ItemSlotsBody({
                    title: "INVENTORY SLOTS",
                    slots,
                    emptyText: "This inventory is empty.",
                    editor,
                    extra: ItemGenerator(),
                })
            ),
        })
    );
};
