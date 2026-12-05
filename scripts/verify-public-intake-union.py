#!/usr/bin/env python3
"""Unify the four exact public Chromium receipts without treating a delta as all cards."""
import json
import re
import subprocess
import sys
from pathlib import Path

URL = "https://card-play-sim.github.io/pokeca-play-table-/"
COMPILED = "data/effect-extensions/compiled.json"
SCOPE = "reports/official-effect-continuation/fixed-2775-scope.json"

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def slot(row):
    print_id = str(row["print"])
    kind = row["effectKind"]
    index = row["effectIndex"]
    require(re.fullmatch(r"[1-9][0-9]{0,7}", print_id) and isinstance(kind, str)
            and kind and type(index) is int and index >= 0, "INVALID_SLOT")
    return (print_id, kind, index)

def verify_conditional_scope(row):
    # Two H prints have a G-only tool dependency. Require both the actual
    # legal DOM receipt and all authenticated isolated predicate cases.
    if slot(row) not in {("45268","ability",0),("46777","ability",0)}:
        return
    scope = row.get("conditionalScope", {})
    require(scope.get("scope") == "HIJ_REACHABLE_PLUS_ISOLATED_OFFICIAL_G_DEPENDENCY"
            and scope.get("dependencyOfficialId") == "44374"
            and scope.get("dependencySourceSha256") == "b17c0d92662eaccf1e91d600fa9c9f18c9b777076b87e6330869e9c9aaefe0b5"
            and scope.get("toolAdopted") is False
            and scope.get("legalPositiveTriggerVerified") is False,
            "IRON_CONDITIONAL_SCOPE_MISSING")
    cases = scope.get("isolatedPredicate", [])
    expected = {(i, n): sorted(types) for i in ("45268","46777") for n,types in (
        ("unattached",["鋼"]),("wrong-tool",["鋼"]),("exact-G-tool",["闘","鋼"]),
        ("bench-exact-G-tool",["闘","鋼"]),("outside-field",["鋼"]),("removed-tool",["鋼"]))}
    require(len(cases)==len(expected) and
            {(c["id"],c["scenario"]):sorted(c["types"]) for c in cases}==expected and
            all(c.get("isolatedPredicateOnly") is True for c in cases),
            "IRON_ISOLATED_PREDICATE_INCOMPLETE")

def expected_slots(old, new, replay=(), target=()):
    def by_id(data):
        rows = data["records"]
        index = {str(r["officialCardId"]): r for r in rows}
        require(len(rows) == len(index), "DUPLICATE_COMPILED_ID")
        return index
    before, after = by_id(old), by_id(new)
    require(set(before) <= set(after), "PREVIOUS_PRINT_REMOVED")
    changed = {k for k, r in after.items() if before.get(k) != r}
    require(len(replay) == len(set(replay)) and set(replay) <= set(target) & set(after),
            "INVALID_PUBLIC_REPLAY_IDS")
    slots = set()
    for k in changed | set(replay):
        row = after[k]
        if row["category"] == "pokemon":
            keys = {(k, kind, i) for kind, field in (("attack", "attacks"), ("ability", "abilities"))
                    for i, _ in enumerate(row[field])}
        else:
            keys = {(k, row["category"], 0)}
        require(keys, "CHANGED_PRINT_NO_EFFECT_SLOTS:" + k)
        slots.update(keys)
    return slots

def verify(receipts, expected, head, base, replay=()):
    require(len(receipts) == 4, "MISSING_PUBLIC_SHARD")
    seen = set()
    release = None
    for row in receipts:
        require(row.get("success") is True and row.get("commit") == head
                and row.get("baseCommit") == base and row.get("publicUrl") == URL,
                "UNVERIFIED_OR_WRONG_RELEASE")
        require(row.get("replayIds", []) == sorted(replay), "REPLAY_SCOPE_RECEIPT_MISMATCH")
        key = row.get("release")
        require(isinstance(key, str) and bool(key), "MISSING_RELEASE_ID")
        if release is None:
            release = key
        require(release == key, "MIXED_PUBLIC_RELEASES")
        want = [slot(x) for x in row["expectedSlots"]]
        got = [slot(x) for x in row["results"]]
        require(len(want) == len(set(want)) and len(got) == len(set(got))
                and set(want) == set(got) and not seen.intersection(got),
                "DUPLICATE_OR_MISSING_PUBLIC_SLOT")
        require(all(x.get("domExecuted") is True and x.get("aiParity") is True
                    and x.get("offlineRestoreExact") is True for x in row["results"]),
                "PUBLIC_GAMEPLAY_PROOF_MISSING")
        for result in row["results"]:
            verify_conditional_scope(result)
        seen.update(got)
    require(seen == expected, "PUBLIC_DELTA_SLOT_MISMATCH")
    return {"state":"PUBLIC_DELTA_VERIFIED", "commit":head, "baseCommit":base,
            "release":release, "publicUrl":URL, "verifiedPrintIds":sorted({x[0] for x in seen}),
            "verifiedSlots":len(seen), "physicalAndroidVerified":False,
            "allCardsComplete":False, "automaticStopAuthorized":False}

def self_test():
    h, b = "a"*40, "b"*40
    print_row = {"print":"2", "effectKind":"attack", "effectIndex":0}
    good = {"success":True, "commit":h, "baseCommit":b, "publicUrl":URL,
            "release":"r", "expectedSlots":[print_row],
            "results":[{**print_row,"domExecuted":True,"aiParity":True,"offlineRestoreExact":True}]}
    empty = {**good,"expectedSlots":[],"results":[]}
    expected = {("2","attack",0)}
    assert verify([good,empty,empty,empty],expected,h,b)["verifiedPrintIds"] == ["2"]
    assert not verify([empty]*4,set(),h,b)["automaticStopAuthorized"]
    for bad in ([good]*4, [empty]*4, [good,empty,empty],
                [{**good,"commit":b},empty,empty,empty],
                [{**good,"release":"other"},empty,empty,empty],
                [{**good,"results":[{**good["results"][0],"aiParity":False}]},empty,empty,empty]):
        try:
            verify(bad,expected,h,b)
        except ValueError:
            continue
        raise AssertionError("FALSE_PUBLIC_UNION_ACCEPTED")
    old = {"records":[]}
    new = {"records":[{"officialCardId":"2","category":"pokemon","attacks":[{}],"abilities":[]}]}
    assert expected_slots(old,new)==expected
    assert expected_slots(new,new,["2"],["2"])==expected
    with_new = {"records":[*new["records"],{"officialCardId":"3","category":"item"}]}
    assert expected_slots(new,with_new,["2"],["2","3"])==expected | {("3","item",0)}
    replay_shards = [{**r,"replayIds":["2"]} for r in [good,empty,empty,empty]]
    assert verify(replay_shards,expected,h,b,["2"])["verifiedPrintIds"]==["2"]
    for bad_replay in (["2","2"], ["3"]):
        try:
            expected_slots(new,new,bad_replay,["2"])
        except ValueError:
            continue
        raise AssertionError("OUT_OF_SCOPE_PUBLIC_REPLAY_ACCEPTED")
    try:
        verify(replay_shards,expected,h,b)
    except ValueError:
        pass
    else:
        raise AssertionError("UNREQUESTED_PUBLIC_REPLAY_ACCEPTED")
    for iron in ("45268","46777"):
        try:
            verify_conditional_scope({"print":iron,"effectKind":"ability","effectIndex":0})
        except ValueError:
            pass
        else:
            raise AssertionError("IRON_UNPROVEN_SCOPE_ACCEPTED")
    print("PUBLIC_INTAKE_UNION_SELF_TEST PASS")

def main(root, base, head, output, requested_replay=""):
    require(all(re.fullmatch(r"[a-f0-9]{40}", x) for x in (base,head)), "INVALID_COMMIT")
    subprocess.run(["git","merge-base","--is-ancestor",base,head],check=True)
    read = lambda rev: json.loads(subprocess.check_output(["git","show",rev+":"+COMPILED]))
    root = Path(root)
    names = ["published-mobile-browser-evidence"] + ["published-mobile-browser-evidence-"+str(i) for i in range(1,4)]
    receipts = [json.loads((root / name / "artifacts/published-intake-battles.json").read_text()) for name in names]
    replay = requested_replay.split(",") if requested_replay else []
    target = json.loads(subprocess.check_output(["git","show",head+":"+SCOPE]))["officialCardIds"]
    result = verify(receipts,expected_slots(read(base),read(head),replay,map(str,target)),head,base,replay)
    if replay:
        result["replayIds"] = sorted(replay)
    Path(output).write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result))

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        main(*sys.argv[1:])
