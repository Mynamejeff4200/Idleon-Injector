/**
 * W1 - Ore Muncher Tab
 *
 * Reverse-engineered from ActorEvents_189._customBlock_OreMunch:
 *   gga.Research[19][2t]     - rank of muncher t
 *   gga.Research[19][2t + 1] - EXP toward the muncher's next rank
 *   gga.Research[20][5t + u] - level of food u on muncher t
 *   cList.OreMunch[t][u]     - [name, base cost, cost scale, bonus per level, description]
 *
 * Munchers live on map ids 3, 25, 33, 34, 35, 44 and 45, in muncher order. Costs, bonuses, rank requirements
 * and EXP rates come from the game's OreMunch helper. In descriptions, "{" is the bonus, "}" is the
 * multiplier (1 + bonus / 100), and "$" is EXP_perHR on muncher 0 food 1 or CostReduxPerRank on muncher 1 food 1.
 */

import van from "../../../../vendor/van-1.6.0.js";
import { readCList, readComputedMany, readGgaEntries, gga } from "../../../../services/api.js";
import { formatNumber } from "../../../../utils/numberFormat.js";
import { toIndexedArray } from "../../../../utils/index.js";
import { useAccountLoad } from "../accountLoadPolicy.js";
import { RefreshButton } from "../components/AccountPageChrome.js";
import { AccountSection } from "../components/AccountSection.js";
import { PersistentAccountListPage } from "../components/PersistentAccountListPage.js";
import { EditableNumberRow } from "../EditableNumberRow.js";
import {
    adjustFormattedIntInput,
    cleanName,
    createStaticRowReconciler,
    largeFormatter,
    largeParser,
    resolveNumberInput,
    toInt,
    writeVerified,
} from "../accountShared.js";

const { div, span } = van.tags;

const RANK_PATH = "Research[19]";
const FOOD_PATH = "Research[20]";
const MUNCHER_MAP_IDS = [3, 25, 33, 34, 35, 44, 45];
const FOODS_PER_MUNCHER = 5;

const foodIndex = (muncher, food) => FOODS_PER_MUNCHER * muncher + food;
const computedNumbers = (results) => results.map((result) => (result.ok ? Number(result.value) : null));
const formatMultiplier = (bonus) => {
    const multiplier = 1 + bonus / 100;
    return multiplier < 1000 ? String(parseFloat(multiplier.toFixed(2))) : formatNumber(multiplier);
};

export const OreMuncherTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Ore Muncher" });
    const munchers = van.state([]);
    const derived = van.state(null);
    const rankStates = MUNCHER_MAP_IDS.map(() => van.state(0));
    const expStates = MUNCHER_MAP_IDS.map(() => van.state(0));
    const foodStates = MUNCHER_MAP_IDS.flatMap(() => Array.from({ length: FOODS_PER_MUNCHER }, () => van.state(0)));
    const listNode = div({ class: "content-stack" });
    const reconcileSections = createStaticRowReconciler(listNode);

    const refreshDerived = async () => {
        const muncherArgs = MUNCHER_MAP_IDS.map((_, muncher) => [muncher, 0]);
        const foodArgs = muncherArgs.flatMap(([muncher]) =>
            Array.from({ length: FOODS_PER_MUNCHER }, (_, food) => [muncher, food])
        );
        try {
            const [bonus, cost, expReq, costRedux, rankReq, expPerHr, reduxPerRank] = await Promise.all([
                readComputedMany("oreMunch", "UpgBonus", foodArgs),
                readComputedMany("oreMunch", "CostQTY", foodArgs),
                readComputedMany("oreMunch", "ExpReq", muncherArgs),
                readComputedMany("oreMunch", "TotalCostRedux", muncherArgs),
                // RankREQ_forBonus takes the food first.
                readComputedMany(
                    "oreMunch",
                    "RankREQ_forBonus",
                    Array.from({ length: FOODS_PER_MUNCHER }, (_, food) => [food, 0])
                ),
                readComputedMany("oreMunch", "EXP_perHR", [[0, 0]]),
                readComputedMany("oreMunch", "CostReduxPerRank", [[0, 0]]),
            ]);
            derived.val = {
                bonus: computedNumbers(bonus),
                cost: computedNumbers(cost),
                expReq: computedNumbers(expReq),
                costRedux: computedNumbers(costRedux),
                rankReq: computedNumbers(rankReq),
                expPerHr: computedNumbers(expPerHr)[0],
                reduxPerRank: computedNumbers(reduxPerRank)[0],
            };
        } catch (caughtError) {
            console.error("[ore-muncher] computed values failed:", caughtError);
            derived.val = null;
        }
    };

    const describeFood = (muncher, food, entry) => {
        const values = derived.val;
        if (!values) return cleanName(entry.description);
        const index = foodIndex(muncher, food);
        const bonus = values.bonus[index] ?? 0;
        let text = entry.description.replace("{", formatNumber(bonus)).replace("}", formatMultiplier(bonus));
        if (muncher === 0 && food === 1) text = text.replace("$", formatNumber(values.expPerHr));
        if (muncher === 1 && food === 1) text = text.replace("$", formatNumber(values.reduxPerRank));

        const parts = [entry.bonusPerLevel === 0 ? "No effect yet" : cleanName(text)];
        const required = values.rankReq[food];
        if (rankStates[muncher].val < required) parts.push(`Unlocks at rank ${required}`);
        // Feeding needs owned ore >= CostQTY, so a fractional cost needs the next whole ore.
        parts.push(`Next feed ${formatNumber(Math.ceil(values.cost[index]))} ${entry.oreName}`);
        return parts.join(" · ");
    };

    const MuncherRow = ({ label, subLabel, path, valueState, badge }) =>
        EditableNumberRow({
            valueState,
            normalize: (raw) => resolveNumberInput(raw, { formatted: true, min: 0, fallback: null }),
            write: async (next) => {
                await writeVerified(path, next);
                void refreshDerived();
                return next;
            },
            renderInfo: () =>
                div(
                    { class: "account-row__name-group" },
                    span({ class: "account-row__name" }, label),
                    span({ class: "account-row__sub-label" }, subLabel)
                ),
            renderBadge: badge,
            adjustInput: (raw, delta, current) => adjustFormattedIntInput(raw, delta, current ?? 0),
            disabled: () => loading.val || Boolean(error.val),
            rowClass: "account-row--wide-controls ore-muncher-row",
            controlsClass: "account-row__controls--xl",
            inputProps: { formatter: largeFormatter, parser: largeParser },
        });

    // Matches the game's menu: the reduction percent, with more decimals as it approaches 100%.
    const formatCostReduction = (redux) => {
        const percent = 100 * (1 - redux);
        const decimals = percent < 10 ? 0 : percent < 90 ? 1 : percent < 99 ? 2 : 3;
        return `${parseFloat(percent.toFixed(decimals))}%`;
    };

    const MuncherSection = (muncher, { mapName, foods }) =>
        AccountSection({
            title: mapName.toUpperCase(),
            note: () => {
                const redux = derived.val?.costRedux[muncher];
                const costNote = redux && redux < 1 ? ` · FEED COST -${formatCostReduction(redux)}` : "";
                return `RANK ${rankStates[muncher].val}${costNote}`;
            },
            body: div(
                { class: "account-item-stack account-item-stack--dense" },
                MuncherRow({
                    label: "Rank",
                    subLabel: () =>
                        derived.val ? `Next rank at ${formatNumber(derived.val.expReq[muncher])} EXP` : "",
                    path: `${RANK_PATH}[${2 * muncher}]`,
                    valueState: rankStates[muncher],
                    badge: (rank) => `RANK ${toInt(rank, { min: 0 })}`,
                }),
                MuncherRow({
                    label: "EXP",
                    subLabel: () =>
                        derived.val ? `Gains ${formatNumber(derived.val.expPerHr)} EXP per AFK hour on ${mapName}` : "",
                    path: `${RANK_PATH}[${2 * muncher + 1}]`,
                    valueState: expStates[muncher],
                    badge: (exp) => formatNumber(exp ?? 0),
                }),
                ...foods.map((entry, food) =>
                    MuncherRow({
                        label: entry.name,
                        subLabel: () => describeFood(muncher, food, entry),
                        path: `${FOOD_PATH}[${foodIndex(muncher, food)}]`,
                        valueState: foodStates[foodIndex(muncher, food)],
                        badge: (level) => `LV ${toInt(level, { min: 0 })}`,
                    })
                )
            ),
        });

    const readMunchers = async () => {
        const [rawList, rawMapNames] = await Promise.all([readCList("OreMunch"), readCList("MapDispName")]);
        const list = toIndexedArray(rawList ?? []).map((foods) => toIndexedArray(foods));
        if (list.length !== MUNCHER_MAP_IDS.length || list.some((foods) => foods.length !== FOODS_PER_MUNCHER)) {
            throw new Error("Ore Muncher data has an unexpected shape. The game may have changed this feature.");
        }

        const costTypes = computedNumbers(
            await readComputedMany(
                "oreMunch",
                "CostType",
                list.flatMap((foods, muncher) => foods.map((_, food) => [muncher, food]))
            )
        );
        const oreIds = [...new Set(costTypes.map((type) => `Ore${type}`))];
        const oreDefs = await readGgaEntries("ItemDefinitionsGET.h", oreIds, ["displayName"]);
        const mapNames = toIndexedArray(rawMapNames ?? []);

        return list.map((foods, muncher) => ({
            mapName: cleanName(mapNames[MUNCHER_MAP_IDS[muncher]], `Muncher ${muncher + 1}`),
            foods: foods.map(([name, , , bonusPerLevel, description], food) => {
                const oreId = `Ore${costTypes[foodIndex(muncher, food)]}`;
                return {
                    name: cleanName(name),
                    description: String(description ?? ""),
                    bonusPerLevel: Number(bonusPerLevel),
                    oreName: cleanName(oreDefs[oreId]?.displayName, oreId),
                };
            }),
        }));
    };

    const load = () =>
        run(async () => {
            munchers.val = await readMunchers();
            reconcileSections(
                munchers.val.map((entry) => entry.foods.map((food) => food.name).join(",")).join("|"),
                () => munchers.val.map((entry, muncher) => MuncherSection(muncher, entry))
            );

            const [ranks, foods] = await Promise.all([gga(RANK_PATH), gga(FOOD_PATH)]);
            const rankValues = toIndexedArray(ranks ?? []);
            const foodValues = toIndexedArray(foods ?? []);
            rankStates.forEach((state, muncher) => (state.val = toInt(rankValues[2 * muncher], { min: 0 })));
            expStates.forEach((state, muncher) => (state.val = toInt(rankValues[2 * muncher + 1], { min: 0 })));
            foodStates.forEach((state, index) => (state.val = toInt(foodValues[index], { min: 0 })));

            await refreshDerived();
        });

    load();

    return PersistentAccountListPage({
        title: "ORE MUNCHER",
        description:
            "Set each Ore Muncher's rank, EXP and food levels. Food bonuses apply at any level, even on foods your muncher's rank has not unlocked yet.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "READING ORE MUNCHERS",
        errorTitle: "ORE MUNCHER READ FAILED",
        initialWrapperClass: "scrollable-panel",
        body: div({ class: "scrollable-panel content-stack" }, listNode),
    });
};
