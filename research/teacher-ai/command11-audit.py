"""Read the frozen training and evaluation receipts without mixing the splits."""
import argparse
from collections import Counter, defaultdict
import gzip
import json
import re


def load_rows(path):
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        for line in stream:
            yield json.loads(line)


def opportunities(row):
    actions = row["candidates"]
    move = row["action"]
    for kind in ("attack_turn", "attach_energy", "retreat", "evolve", "use_ability"):
        if move["type"] == "end_turn" and any(a["type"] == kind for a in actions):
            yield "pass_with_" + kind
    if move["type"] == "evolve" and any(
        a["type"] == "use_ability" and a.get("sourceInstanceId") == move.get("targetInstanceId")
        for a in actions
    ):
        yield "evolve_with_predecessor_ability"


def active_energy(snapshot, actor):
    player = next(p for p in snapshot["players"] if p["id"] == actor)
    active = player.get("active") or {}
    return len(active.get("energyCards") or [])


def audit(train, reviews, independent):
    assert train["trainingSource"] == "development only"
    pairs = train["pairs"]
    training_seeds = {r["seed"] for r in pairs}
    source_counts = Counter(r["label"]["source"] for r in pairs if r["label"]["target"])
    learned = Counter()
    outcomes = Counter()
    categories = Counter()
    decks = defaultdict(lambda: defaultdict(set))
    deck_ids = {}
    evidence = []
    override_cases = []
    reviews_seen = 0
    reproducible = 0
    for match in load_rows(reviews):
        reviews_seen += 1
        reproducible += bool(match["reproduced"])
        categories.update({f["cause"] for f in match["findings"]})

    for item in load_rows(independent):
        lane = "alternate" if "holdout-reserve" in item["lane"] else "standard"
        match = item["receipt"]
        assert match["seed"] not in training_seeds
        ids = match["log"][0]["observation"]["referenceEffectValidation"]["sourceDeckIds"]
        assert deck_ids.setdefault(lane, ids) == ids
        i3 = item["lane"].startswith("I3")
        outcome = "win" if match["winner"] == match["proSeat"] else "loss"
        if i3:
            outcomes[lane + ":" + outcome] += 1
        for row in match["log"]:
            actor = row["actor"]
            for player in row["observation"]["players"]:
                seat = player["id"]
                for card in player["hand"]:
                    physical = card.get("id", "")
                    official = card.get("validationReference", {}).get("officialCardId")
                    if re.fullmatch(r"reference-[01]-\d+", physical) and official:
                        decks[(lane, seat)][physical].add(str(official))
            if not i3:
                continue
            policy = "I3" if actor == match["proSeat"] else "v259"
            label = outcome if policy == "I3" else ("loss" if outcome == "win" else "win")
            prefix = policy + ":" + label + ":"
            learned[prefix + "actions"] += 1
            learned.update(prefix + signal for signal in opportunities(row))
            receipt = row.get("receipt") or {}
            if receipt.get("reason") != "learned_action_priority":
                continue
            rule = receipt.get("rule") or {}
            change = str(rule.get("avoidedType")) + "->" + row["action"]["type"]
            learned[prefix + change] += 1
            if change in {"evolve->end_turn", "play_item->end_turn", "attach_energy->retreat"}:
                override_cases.append({
                    "lane": lane, "file": item["file"], "seed": match["seed"],
                    "firstPlayer": match["firstPlayer"], "actor": actor,
                    "turnNumber": row["turnNumber"], "action": row["action"],
                    "board": [[p["id"], (p["active"] or {}).get("id"), p["prizes"]]
                              for p in row["observation"]["players"]],
                    "override": change,
                    "alternatives": [a for a in row["candidates"] if a["type"] == rule["avoidedType"]],
                    "prefix": [{"actor": prior["actor"], "action": prior["action"]}
                               for prior in match["log"][:row["step"]]],
                })
            if row.get("nextTurn"):
                before = {p["id"]: p["prizes"] for p in row["observation"]["players"]}
                after = {p["id"]: p["prizes"] for p in row["nextTurn"]["players"]}
                other = next(seat for seat in before if seat != actor)
                evidence.append({
                    "file": item["file"], "lane": lane, "step": row["step"],
                    "outcome": outcome, "override": change,
                    "ourPrizesGained": before[actor] - after[actor],
                    "theirPrizesGained": before[other] - after[other],
                    "activeEnergyBefore": active_energy(row["observation"], actor),
                })
    prints = {}
    for (lane, seat), cards in decks.items():
        prints[lane + ":" + seat] = {
            "sourceDeckId": deck_ids[lane][0 if seat == "you" else 1],
            "observedInstances": len(cards),
            "conflicts": {k: sorted(v) for k, v in cards.items() if len(v) != 1},
            "confirmedPrintCounts": dict(Counter(next(iter(v)) for v in cards.values() if len(v) == 1)),
            "instances": {k: next(iter(v)) for k, v in cards.items() if len(v) == 1},
        }
    return {
        "training": {"pairs": len(pairs), "distinctSeeds": len(training_seeds), "labels": source_counts},
        "reviews": {"cases": reviews_seen, "exact": reproducible, "signals": categories},
        "i3": {"outcomes": outcomes, "actions": learned, "overrideFollowups": evidence},
        "deckEvidence": prints,
    }, override_cases


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("training")
    parser.add_argument("reviews")
    parser.add_argument("independent")
    parser.add_argument("output")
    parser.add_argument("--cases")
    parser.add_argument("--live")
    args = parser.parse_args()
    with open(args.training, encoding="utf-8") as source:
        training = json.load(source)
    report, cases = audit(training, args.reviews, args.independent)
    if args.live:
        with open(args.live, encoding="utf-8") as source:
            live = json.load(source)
        decisions = live["aiDecisions"]
        report["live"] = {
            "matchId": live["matchId"], "decisions": len(decisions),
            "events": len(live["events"]),
            "recordedTreeSelections": sum(d["reason"] == "teacher_tree" for d in decisions),
            "selectionReasons": Counter(d["reason"] for d in decisions),
            "nonSelectedTreeAttemptsRecorded": False,
        }
    if args.cases:
        with open(args.cases, "w", encoding="utf-8") as destination:
            json.dump(cases, destination, ensure_ascii=False)
    with open(args.output, "w", encoding="utf-8") as destination:
        json.dump(report, destination, ensure_ascii=False, indent=2)
        destination.write("\n")


if __name__ == "__main__":
    main()
