"""Classify only trusted GitHub job metadata; never grant a card receipt."""
import json
import sys

def jobs_by_name(data):
    jobs = data["jobs"]
    if not isinstance(jobs,list) or data["total_count"] != len(jobs):
        raise ValueError("INCOMPLETE_JOB_LIST")
    result = {}
    for j in jobs:
        name = j["name"]
        if name in result:
            raise ValueError("DUPLICATE_JOB")
        result[name] = j
    return result

def completed(job, conclusion):
    return job.get("status") == "completed" and job.get("conclusion") == conclusion

def quarantine_no_work(data):
    job = jobs_by_name(data).get("synthesize",{})
    if not completed(job,"success"):
        return False
    steps = {}
    for step in job.get("steps",[]):
        if step["name"] in steps:
            raise ValueError("DUPLICATE_STEP")
        steps[step["name"]] = step
    expected = {
        "Verify generator boundaries and restore exact source checkpoint":"success",
        "Recognize an explicitly empty restored worklist":"success",
        "Choose evidence-verified reviewed route before model setup":"skipped",
        "Build pinned local CPU inference and verify public model bytes":"skipped",
        "Generate candidate source and retry failed engine checks in isolated offline tree":"skipped",
    }
    return all(completed(steps.get(name,{}),conclusion) for name,conclusion in expected.items())

def handoff_no_work(data):
    jobs = jobs_by_name(data)
    if completed(jobs.get("handoff",{}),"success"):
        return False
    if completed(jobs.get("origin-check",{}),"success") and completed(jobs.get("handoff",{}),"skipped"):
        return True
    raise ValueError("NO_VERIFIED_HANDOFF_OUTCOME")

def self_test():
    def step(name,conclusion):
        return {"name":name,"status":"completed","conclusion":conclusion}
    def listing(*jobs):
        return {"total_count":len(jobs),"jobs":list(jobs)}
    steps = [
        step("Verify generator boundaries and restore exact source checkpoint","success"),
        step("Recognize an explicitly empty restored worklist","success"),
        step("Choose evidence-verified reviewed route before model setup","skipped"),
        step("Build pinned local CPU inference and verify public model bytes","skipped"),
        step("Generate candidate source and retry failed engine checks in isolated offline tree","skipped"),
    ]
    synth = {**step("synthesize","success"),"steps":steps}
    assert quarantine_no_work(listing(synth))
    for i in range(len(steps)):
        assert not quarantine_no_work(listing({**synth,"steps":steps[:i]+steps[i+1:]}))
        assert not quarantine_no_work(listing({**synth,"steps":steps[:i]+[{**steps[i],"conclusion":"failure"}]+steps[i+1:]}))
    assert not quarantine_no_work(listing({**synth,"conclusion":"failure"}))
    assert not quarantine_no_work(listing({**synth,"steps":steps[:-1]+[step(steps[-1]["name"],"success")]}))
    assert not quarantine_no_work(listing())
    assert handoff_no_work(listing(step("origin-check","success"),step("handoff","skipped")))
    assert not handoff_no_work(listing(step("handoff","success")))
    for bad in [listing(step("handoff","skipped")),listing(step("origin-check","failure"),step("handoff","skipped")),listing(step("origin-check","success"),step("handoff","failure"))]:
        try:
            handoff_no_work(bad)
        except ValueError:
            continue
        raise AssertionError("invalid handoff accepted")
    for bad in [{"total_count":2,"jobs":[synth]},listing(synth,synth)]:
        try:
            quarantine_no_work(bad)
        except ValueError:
            continue
        raise AssertionError("invalid job list accepted")
    print("UNKNOWN_NO_WORK_CHAIN_SELF_TEST PASS")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        mode, path = sys.argv[1:]
        with open(path,encoding="utf-8") as f:
            data = json.load(f)
        fn = {"quarantine":quarantine_no_work,"handoff":handoff_no_work}[mode]
        print("true" if fn(data) else "false")
