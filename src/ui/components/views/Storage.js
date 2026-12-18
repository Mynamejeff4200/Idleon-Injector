/**
 * Storage View
 * Account storage chest: gga.ChestOrder / gga.ChestQuantity.
 * Supports editing stack counts, clearing slots and generating items.
 */

import van from "../../vendor/van-1.6.0.js";
import { gga, readGgaEntries } from "../../services/api.js";
import { VIEWS } from "../../state/constants.js";
import { toIndexedArray } from "../../utils/index.js";
import { writeManyVerified, writeVerified } from "./account/accountShared.js";
import { useAccountLoad } from "./account/accountLoadPolicy.js";
import { RefreshButton } from "./account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "./account/components/PersistentAccountListPage.js";
import { ItemGenerator } from "./items/ItemGenerator.js";
import { BLANK_ITEM, ItemSlotsBody, isEquipmentDef, readItemSlots } from "./items/ItemSlotsPage.js";

const { div } = van.tags;

export const Storage = () => {
    const { loading, error, run } = useAccountLoad({ label: "Storage" });
    const slots = van.state([]);

    const load = () =>
        run(async () => {
            const [order, quantity] = await Promise.all([gga("ChestOrder"), gga("ChestQuantity")]);
            slots.val = await readItemSlots(order, quantity);
        });

    const addToStorage = async (item, count) => {
        const defs = await readGgaEntries("ItemDefinitionsGET.h", [item.id], ["typeGen"]);
        if (!defs[item.id]) throw new Error(`${item.id} is not a known item.`);
        if (isEquipmentDef(defs[item.id])) throw new Error("Equipment does not stack. Use Drop on character instead.");

        const order = toIndexedArray(await gga("ChestOrder"));
        const stack = order.indexOf(item.id);
        let result;
        if (stack >= 0) {
            const current = Number(await gga(`ChestQuantity[${stack}]`)) || 0;
            await writeVerified(`ChestQuantity[${stack}]`, current + count);
            result = `Added ${count.toLocaleString("en-US")} ${item.name} to the stack in slot #${stack + 1}.`;
        } else {
            const empty = order.indexOf(BLANK_ITEM);
            if (empty < 0) throw new Error("Storage has no empty slot.");
            await writeManyVerified([
                { path: `ChestQuantity[${empty}]`, value: count },
                { path: `ChestOrder[${empty}]`, value: item.id },
            ]);
            result = `Put ${count.toLocaleString("en-US")} ${item.name} into empty slot #${empty + 1}.`;
        }
        await load();
        return result;
    };

    const editor = {
        paths: () => ({ order: "ChestOrder", quantity: "ChestQuantity" }),
        readOnlyReason: () => "",
        guard: async () => {},
        reload: load,
    };

    load();

    return div(
        { id: VIEWS.STORAGE.id, class: "tab-pane" },
        PersistentAccountListPage({
            title: "STORAGE",
            description: "Browse and edit the account storage chest, or generate new items.",
            actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
            state: { loading, error },
            loadingText: "READING STORAGE",
            errorTitle: "STORAGE READ FAILED",
            body: div(
                { class: "item-slots-page" },
                ItemSlotsBody({
                    title: "STORAGE SLOTS",
                    slots,
                    emptyText: "Storage is empty.",
                    editor,
                    extra: ItemGenerator({
                        directAction: {
                            label: "ADD TO STORAGE",
                            tooltip:
                                "Adds a stackable item straight into storage, onto its stack or into an empty slot.",
                            run: addToStorage,
                        },
                    }),
                })
            ),
        })
    );
};
