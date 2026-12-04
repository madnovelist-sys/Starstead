"""The in-game economy: colony tokens, the exchange, gifts, trades, the family chest,
market stalls and contracts between family members.

Tokens exist only inside the game. They can't be bought, and they never convert to play time.
Every transfer happens inside one transaction and checks both sides first, so nothing can be
duplicated or spent twice.
"""

from . import content as C
from .store import ActionError, clean_text
from .world import (_inv_add, _live_pos, _near, _placed, gain, player, require_play, save_player, save_world,
                    world)

MAX_TRADES = 40


def coins(p):
    return p.setdefault("coins", C.START_COINS)


def _count(d):
    """Validate an {item: n} mapping from the client."""
    out = {}
    for k, n in (d or {}).items():
        n = int(n)
        if n < 0 or k not in C.ITEMS or C.ITEMS[k].get("tool"):
            raise ActionError("That can't be traded.")
        if n:
            out[k] = n
    return out


def _has(p, items, coin=0):
    missing = [f"{n - p['inv'].get(k, 0)} {C.ITEMS[k]['name'].lower()}" for k, n in items.items() if p["inv"].get(k, 0) < n]
    if coin and coins(p) < coin:
        missing.append(f"{coin - coins(p)} tokens")
    return missing


def _move(src, dst, items, coin=0):
    for k, n in items.items():
        src["inv"][k] -= n
        if src["inv"][k] <= 0:
            del src["inv"][k]
        _inv_add(dst, k, n)
    if coin:
        src["coins"] = coins(src) - coin
        dst["coins"] = coins(dst) + coin


def _member(st, mid):
    m = st.member(int(mid or 0))
    if not m:
        raise ActionError("Choose someone in the household.")
    return m


def _describe(items, coin=0):
    parts = [f"{n} {C.ITEMS[k]['name'].lower()}" for k, n in items.items()]
    if coin:
        parts.append(f"{coin} token{'s' if coin != 1 else ''}")
    return ", ".join(parts) or "nothing"


# =================================================================== needs drawn from bag, then family chest

def take_needs(st, w, member, p, needs):
    """Use materials from your bag first, then the family chest if you're allowed to take from it."""
    chest = w.setdefault("chest", {})
    may = member["settings"].get("chest_take", True)
    short = []
    for k, n in needs.items():
        have = p["inv"].get(k, 0) + (chest.get(k, 0) if may else 0)
        if have < n:
            short.append(f"{n - have} {C.ITEMS[k]['name'].lower()}")
    if short:
        raise ActionError("You still need " + ", ".join(short) + ".")
    used_chest = {}
    for k, n in needs.items():
        mine = min(n, p["inv"].get(k, 0))
        if mine:
            p["inv"][k] -= mine
            if p["inv"][k] <= 0:
                del p["inv"][k]
        rest = n - mine
        if rest:
            chest[k] -= rest
            if chest[k] <= 0:
                del chest[k]
            used_chest[k] = rest
    return used_chest


# =================================================================== the colony exchange

def _at(st, member, obj, dist=130):
    p = _live_pos(st, member["id"], player(st, member["id"]))
    o = C.OBJECTS[obj]
    if p["scene"] != o["scene"] or not _near(p, *o["anchor"], dist):
        raise ActionError(f"Walk over to the {o['name'].lower()} first.")
    return p


def sell(st, member, item, n=1):
    require_play(st, member)
    p = _at(st, member, "exchange")
    n = max(1, int(n))
    price = C.EXCHANGE_SELL.get(item)
    if not price:
        raise ActionError("The exchange doesn't take that.")
    if p["inv"].get(item, 0) < n:
        raise ActionError("You don't have that many.")
    p["inv"][item] -= n
    if not p["inv"][item]:
        del p["inv"][item]
    p["coins"] = coins(p) + price * n
    gain(p, "trade", 1.5, "sell:" + item)
    save_player(st, member["id"], p)
    return {"coins": p["coins"], "got": price * n}


def buy(st, member, item, n=1):
    require_play(st, member)
    p = _at(st, member, "exchange")
    n = max(1, min(20, int(n)))
    price = C.EXCHANGE_BUY.get(item)
    if not price:
        raise ActionError("The exchange doesn't stock that.")
    if coins(p) < price * n:
        raise ActionError(f"That costs {price * n} tokens. You have {coins(p)}.")
    p["coins"] = coins(p) - price * n
    _inv_add(p, item, n)
    save_player(st, member["id"], p)
    return {"coins": p["coins"]}


# =================================================================== gifts and trades

def gift(st, member, to, items, coin=0):
    require_play(st, member)
    target = _member(st, to)
    if target["id"] == member["id"]:
        raise ActionError("That's you!")
    items, coin = _count(items), max(0, int(coin or 0))
    if not items and not coin:
        raise ActionError("Choose something to give.")
    p, q = player(st, member["id"]), player(st, target["id"])
    missing = _has(p, items, coin)
    if missing:
        raise ActionError("You don't have " + ", ".join(missing) + ".")
    _move(p, q, items, coin)
    gain(p, "trade", 2, "gift")
    save_player(st, member["id"], p)
    save_player(st, target["id"], q)
    st.log(member["id"], "gift", f"{member['name']} gave {target['name']} {_describe(items, coin)}.")
    return {"coins": p["coins"]}


def trade_offer(st, member, to, give, want, give_coin=0, want_coin=0):
    require_play(st, member)
    target = _member(st, to)
    if target["id"] == member["id"]:
        raise ActionError("Trade with someone else.")
    give, want = _count(give), _count(want)
    give_coin, want_coin = max(0, int(give_coin or 0)), max(0, int(want_coin or 0))
    if not (give or give_coin) or not (want or want_coin):
        raise ActionError("A trade needs something on both sides.")
    p = player(st, member["id"])
    missing = _has(p, give, give_coin)
    if missing:
        raise ActionError("You don't have " + ", ".join(missing) + ".")
    w = world(st)
    trades = w.setdefault("trades", [])
    if len([t for t in trades if t["status"] == "open" and t["from"] == member["id"]]) >= 6:
        raise ActionError("You have plenty of open offers already.")
    tid = f"t{w['nextId']}"
    w["nextId"] += 1
    trades.append({"id": tid, "from": member["id"], "to": target["id"], "give": give, "want": want,
                   "giveCoin": give_coin, "wantCoin": want_coin, "status": "open", "ts": st.now()})
    w["trades"] = trades[-MAX_TRADES:]
    save_world(st, w)
    return {"id": tid}


def _trade(w, tid):
    t = next((t for t in w.get("trades", []) if t["id"] == tid), None)
    if not t:
        raise ActionError("That offer is gone.")
    if t["status"] != "open":
        raise ActionError("That offer has already been settled.")
    return t


def trade_answer(st, member, tid, accept):
    require_play(st, member)
    w = world(st)
    t = _trade(w, tid)
    if t["to"] != member["id"]:
        raise ActionError("That offer isn't for you.", 403)
    if not accept:
        t["status"] = "declined"
        save_world(st, w)
        return {"status": "declined"}
    giver, taker = player(st, t["from"]), player(st, member["id"])
    if _has(giver, t["give"], t["giveCoin"]):
        t["status"] = "failed"
        save_world(st, w)
        raise ActionError("They no longer have what they offered, so the trade was cancelled.")
    missing = _has(taker, t["want"], t["wantCoin"])
    if missing:
        raise ActionError("You don't have " + ", ".join(missing) + ".")
    _move(giver, taker, t["give"], t["giveCoin"])
    _move(taker, giver, t["want"], t["wantCoin"])
    t["status"] = "done"
    gain(taker, "trade", 3, "trade")
    gain(giver, "trade", 3, "trade")
    save_player(st, t["from"], giver)
    save_player(st, member["id"], taker)
    save_world(st, w)
    other = st.member(t["from"])
    st.log(member["id"], "trade", f"{other['name']} and {member['name']} traded: "
           f"{_describe(t['give'], t['giveCoin'])} for {_describe(t['want'], t['wantCoin'])}.")
    return {"status": "done"}


def trade_cancel(st, member, tid):
    w = world(st)
    t = _trade(w, tid)
    if t["from"] != member["id"]:
        raise ActionError("Only the person who made the offer can withdraw it.", 403)
    t["status"] = "withdrawn"
    save_world(st, w)


# =================================================================== the family chest

def chest(st, member, op, item, n=1):
    require_play(st, member)
    p = _at(st, member, "chest", 110)
    w = world(st)
    box = w.setdefault("chest", {})
    n = max(1, int(n))
    if item not in C.ITEMS or C.ITEMS[item].get("tool"):
        raise ActionError("That doesn't go in the chest.")
    if op == "put":
        if p["inv"].get(item, 0) < n:
            raise ActionError("You don't have that many.")
        p["inv"][item] -= n
        if not p["inv"][item]:
            del p["inv"][item]
        box[item] = box.get(item, 0) + n
    elif op == "take":
        if not member["settings"].get("chest_take", True):
            raise ActionError("Ask an administrator before taking things from the family chest.", 403)
        if box.get(item, 0) < n:
            raise ActionError("There aren't that many in the chest.")
        box[item] -= n
        if not box[item]:
            del box[item]
        _inv_add(p, item, n)
    else:
        raise ActionError("Put or take?")
    log = w.setdefault("chestLog", [])
    log.append({"by": member["id"], "op": op, "item": item, "n": n, "ts": st.now()})
    w["chestLog"] = log[-30:]
    save_player(st, member["id"], p)
    save_world(st, w)


# =================================================================== market stalls

def _stall(w, pid, member=None, near=None):
    o = _placed(w, pid)
    if o["kind"] != "stall":
        raise ActionError("That isn't a market stall.")
    return o


def stall_list(st, member, pid, item, n, price):
    require_play(st, member)
    w = world(st)
    o = _stall(w, pid)
    if o["owner"] != member["id"]:
        raise ActionError("Only the stall's owner can set out goods.", 403)
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if p["scene"] != o["scene"] or not _near(p, o["x"], o["y"], 120):
        raise ActionError("Walk over to your stall first.")
    n, price = max(1, int(n)), max(1, min(999, int(price)))
    if item not in C.ITEMS or C.ITEMS[item].get("tool"):
        raise ActionError("That can't be sold.")
    if p["inv"].get(item, 0) < n:
        raise ActionError("You don't have that many.")
    goods = o["data"].setdefault("goods", [])
    if len(goods) >= 6:
        raise ActionError("The stall is full. Take something down first.")
    p["inv"][item] -= n
    if not p["inv"][item]:
        del p["inv"][item]
    goods.append({"item": item, "n": n, "price": price})
    save_player(st, member["id"], p)
    save_world(st, w)


def stall_unlist(st, member, pid, idx):
    require_play(st, member)
    w = world(st)
    o = _stall(w, pid)
    if o["owner"] != member["id"]:
        raise ActionError("Only the stall's owner can take goods down.", 403)
    goods = o["data"].get("goods", [])
    try:
        g = goods.pop(int(idx))
    except (IndexError, ValueError):
        raise ActionError("Unknown listing.")
    p = player(st, member["id"])
    _inv_add(p, g["item"], g["n"])
    save_player(st, member["id"], p)
    save_world(st, w)


def stall_buy(st, member, pid, idx, n=1):
    """Buy from someone's stall. Works whether or not the owner is playing; the tokens go straight to them."""
    require_play(st, member)
    w = world(st)
    o = _stall(w, pid)
    if o["owner"] == member["id"]:
        raise ActionError("That's your own stall.")
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if p["scene"] != o["scene"] or not _near(p, o["x"], o["y"], 120):
        raise ActionError("Walk over to the stall first.")
    goods = o["data"].get("goods", [])
    try:
        g = goods[int(idx)]
    except (IndexError, ValueError):
        raise ActionError("That's sold out.")
    n = max(1, min(int(n), g["n"]))
    cost = g["price"] * n
    if coins(p) < cost:
        raise ActionError(f"That costs {cost} tokens. You have {coins(p)}.")
    owner = player(st, o["owner"])
    p["coins"] = coins(p) - cost
    owner["coins"] = coins(owner) + cost
    _inv_add(p, g["item"], n)
    g["n"] -= n
    if g["n"] <= 0:
        goods.pop(int(idx))
    gain(owner, "trade", 2, "stall-sale")
    save_player(st, member["id"], p)
    save_player(st, o["owner"], owner)
    save_world(st, w)
    seller = st.member(o["owner"])
    st.log(member["id"], "trade", f"{member['name']} bought {n} {C.ITEMS[g['item']]['name'].lower()} "
           f"from {seller['name'] if seller else 'a'}'s stall.")
    return {"coins": p["coins"]}


# =================================================================== contracts

def contract_post(st, member, want, reward, note=""):
    """Ask the family for something and promise tokens. The tokens are held until someone delivers."""
    require_play(st, member)
    want, reward = _count(want), int(reward or 0)
    if not want:
        raise ActionError("Say what you need.")
    if not 1 <= reward <= 500:
        raise ActionError("Offer 1 to 500 tokens.")
    p = player(st, member["id"])
    if coins(p) < reward:
        raise ActionError(f"You only have {coins(p)} tokens.")
    w = world(st)
    open_ = [c for c in w.setdefault("contracts", []) if c["status"] == "open"]
    if len([c for c in open_ if c["by"] == member["id"]]) >= 4:
        raise ActionError("You already have four open requests.")
    p["coins"] = coins(p) - reward
    cid = f"k{w['nextId']}"
    w["nextId"] += 1
    w["contracts"].append({"id": cid, "by": member["id"], "want": want, "reward": reward,
                           "note": clean_text(note, 120), "status": "open", "ts": st.now()})
    w["contracts"] = w["contracts"][-MAX_TRADES:]
    save_player(st, member["id"], p)
    save_world(st, w)
    st.log(member["id"], "trade", f"{member['name']} posted a request: {_describe(want)} for {reward} tokens.")
    return {"id": cid}


def _contract(w, cid):
    c = next((c for c in w.get("contracts", []) if c["id"] == cid), None)
    if not c or c["status"] != "open":
        raise ActionError("That request is no longer open.")
    return c


def contract_fill(st, member, cid):
    require_play(st, member)
    w = world(st)
    c = _contract(w, cid)
    if c["by"] == member["id"]:
        raise ActionError("That's your own request.")
    p, poster = player(st, member["id"]), player(st, c["by"])
    missing = _has(p, c["want"])
    if missing:
        raise ActionError("You still need " + ", ".join(missing) + ".")
    _move(p, poster, c["want"])
    p["coins"] = coins(p) + c["reward"]
    c["status"], c["filledBy"] = "done", member["id"]
    gain(p, "trade", 4, "contract")
    save_player(st, member["id"], p)
    save_player(st, c["by"], poster)
    save_world(st, w)
    who = st.member(c["by"])
    st.log(member["id"], "trade", f"{member['name']} filled {who['name'] if who else 'a'}'s request "
           f"({_describe(c['want'])}) and earned {c['reward']} tokens.")
    return {"coins": p["coins"]}


def contract_cancel(st, member, cid):
    w = world(st)
    c = _contract(w, cid)
    if c["by"] != member["id"] and not st.is_admin(member):
        raise ActionError("Only the person who posted it can withdraw it.", 403)
    poster = player(st, c["by"])
    poster["coins"] = coins(poster) + c["reward"]
    c["status"] = "withdrawn"
    save_player(st, c["by"], poster)
    save_world(st, w)
