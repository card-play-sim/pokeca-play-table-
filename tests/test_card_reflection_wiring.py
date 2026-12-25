"""Static guardrails for card-state -> screen reflection. Not a browser E2E test."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
UI = (ROOT / "ui" / "mobile.js").read_text(encoding="utf-8")


class CardReflectionWiringTests(unittest.TestCase):
    def test_engine_change_triggers_render(self):
        self.assertIn("onChange:change=>", UI)
        self.assertIn("render();},onSessionChange:", UI)

    def test_hand_is_rendered_from_current_player_hand(self):
        self.assertIn("you.hand.map(c=>cardHTML(c,s,you,true))", UI)
        self.assertIn("$('hand-count').textContent=you.handCount+'枚'", UI)

    def test_bench_and_active_use_current_snapshot(self):
        self.assertIn("p.bench[i]?cardHTML(p.bench[i],s,p)", UI)
        self.assertIn("p.active?cardHTML(p.active,s,p)", UI)

    def test_attached_energy_uses_card_instance_state(self):
        self.assertIn("card.energyCards?.length", UI)
        self.assertIn("for(const energy of card.energyCards||[])", UI)
        self.assertIn("(card.tools||[]).map(tool", UI)
        components = (ROOT / "ui/table-components.js").read_text(encoding="utf-8")
        self.assertIn("for(const c of cards||[])", components)
        self.assertIn("g.count++", components)
        self.assertIn("c.isSpecial===true", components)

    def test_failed_dispatch_does_not_claim_success(self):
        failure = UI.split("const result=dispatchWithPlayedCard(playerId,action);", 1)[1].split("selected=null;highlight();", 1)[0]
        self.assertIn("if(!result.ok){", failure)
        self.assertIn("toast(", failure)
        self.assertIn("return result;", failure)
        self.assertIn("if(result.viewError)toast(", UI)
        played = UI.split("function dispatchWithPlayedCard(", 1)[1].split("function dispatch(", 1)[0]
        self.assertIn("const result=port.dispatch(playerId,action,options);", played)
        self.assertIn("if(result.ok&&source){", played)

    def test_restore_uses_port_and_rerender_hook(self):
        self.assertIn("await restoreStoredGame(await store.read(entry.matchId))", UI)
        stored = UI.split("async function restoreStoredGame(snapshot){", 1)[1].split("function restoreLiveGame(snapshot){", 1)[0]
        self.assertIn("return restoreLiveGame(snapshot)", stored)
        self.assertIn("const result=restoreLiveGame(snapshot)", stored)
        restore = UI.split("function restoreLiveGame(snapshot){", 1)[1].split("port=Pokeca.createUIPort", 1)[0]
        self.assertIn("const result=port.restoreSession(snapshot);", restore)
        self.assertIn("if(result.ok)Pokeca.markLiveCoinGame(game);", restore)
        self.assertIn("onChange:change=>", UI)


if __name__ == "__main__":
    unittest.main()
