"""Prayer Circle: a private group of 2-5 people who see only whether each member has logged today.

No ranking, no history, no streak comparison: the point is gentle company, not competition.
"""
import secrets
from datetime import datetime, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

MAX_MEMBERS = 5
MAX_CIRCLES = 3
PRAYERS = ('Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya')
CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'  # no 0/O, 1/I/L


def new_code() -> str:
    return ''.join(secrets.choice(CODE_ALPHABET) for _ in range(6))


def first_name(name: str | None) -> str:
    value = (name or '').strip().split(' ')[0]
    return value[:20] or 'Sahabat'


def local_today(tz: str | None) -> str:
    try:
        zone = ZoneInfo(tz or 'Asia/Jakarta')
    except Exception:
        zone = ZoneInfo('Asia/Jakarta')
    return datetime.now(zone).date().isoformat()


class CreateCircle(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class JoinCircle(BaseModel):
    code: str = Field(min_length=6, max_length=6)


class Nudge(BaseModel):
    member_id: str = Field(min_length=1, max_length=80)


def register_circle_routes(router, db, current_user, Data, send_push):
    def require_account(user):
        if user.get('guest'):
            raise HTTPException(403, 'Masuk dengan akun untuk memakai Lingkaran Sholat.')

    async def owned(circle_id: str, user) -> dict:
        circle = await db.circles.find_one({'id': circle_id, 'members': user['user_id']}, {'_id': 0})
        if not circle:
            raise HTTPException(404, 'Lingkaran tidak ditemukan.')
        return circle

    async def view(circle: dict, user) -> dict:
        ids = circle['members']
        users = {u['user_id']: u async for u in db.users.find({'user_id': {'$in': ids}}, {'_id': 0, 'user_id': 1, 'name': 1})}
        zones = {s['user_id']: s.get('timezone') async for s in db.settings.find({'user_id': {'$in': ids}}, {'_id': 0, 'user_id': 1, 'timezone': 1})}
        today = {uid: local_today(zones.get(uid)) for uid in ids}
        rows = await db.logs.aggregate([
            {'$match': {'$or': [{'user_id': uid, 'date': today[uid]} for uid in ids]}},
            {'$group': {'_id': '$user_id', 'prayers': {'$addToSet': '$prayer'}}},
        ]).to_list(length=MAX_MEMBERS)
        done = {row['_id']: len(set(row['prayers']) & set(PRAYERS)) for row in rows}
        sender_day = local_today(zones.get(user['user_id']))
        nudged = {n['to'] async for n in db.circle_nudges.find({'circle': circle['id'], 'from': user['user_id'], 'date': sender_day}, {'_id': 0, 'to': 1})}
        # Join order, never sorted by score.
        members = [{'id': uid, 'name': first_name(users.get(uid, {}).get('name')), 'done': done.get(uid, 0), 'me': uid == user['user_id'],
                    'nudged': uid in nudged} for uid in ids]
        return {'id': circle['id'], 'name': circle['name'], 'code': circle['code'], 'owner': circle['owner'] == user['user_id'],
                'members': members, 'full': len(ids) >= MAX_MEMBERS}

    @router.get('/circles', response_model=Data)
    async def list_circles(user=Depends(current_user)):
        circles = await db.circles.find({'members': user['user_id']}, {'_id': 0}).sort('created_at', 1).to_list(length=MAX_CIRCLES)
        return Data(data={'circles': [await view(c, user) for c in circles], 'max_members': MAX_MEMBERS, 'max_circles': MAX_CIRCLES})

    @router.post('/circles', response_model=Data)
    async def create_circle(body: CreateCircle, user=Depends(current_user)):
        require_account(user)
        if await db.circles.count_documents({'members': user['user_id']}) >= MAX_CIRCLES:
            raise HTTPException(409, f'Maksimal {MAX_CIRCLES} lingkaran.')
        for _ in range(5):
            circle = {'id': f'circle_{uuid4().hex[:12]}', 'code': new_code(), 'name': body.name.strip(), 'owner': user['user_id'],
                      'members': [user['user_id']], 'created_at': datetime.now(timezone.utc).isoformat()}
            try:
                await db.circles.insert_one(dict(circle))
                return Data(data=await view(circle, user))
            except DuplicateKeyError:
                continue
        raise HTTPException(503, 'Coba lagi sebentar.')

    @router.post('/circles/join', response_model=Data)
    async def join_circle(body: JoinCircle, user=Depends(current_user)):
        require_account(user)
        code = body.code.strip().upper()
        if await db.circles.count_documents({'members': user['user_id']}) >= MAX_CIRCLES:
            raise HTTPException(409, f'Maksimal {MAX_CIRCLES} lingkaran.')
        # Atomic: only joins while there is room, so two people cannot both take the last seat.
        await db.circles.update_one({'code': code, f'members.{MAX_MEMBERS - 1}': {'$exists': False}},
                                    {'$addToSet': {'members': user['user_id']}})
        circle = await db.circles.find_one({'code': code}, {'_id': 0})
        if not circle:
            raise HTTPException(404, 'Kode tidak ditemukan.')
        if user['user_id'] not in circle['members']:
            raise HTTPException(409, 'Lingkaran sudah penuh.')
        return Data(data=await view(circle, user))

    @router.post('/circles/{circle_id}/leave', response_model=Data)
    async def leave_circle(circle_id: str, user=Depends(current_user)):
        circle = await owned(circle_id, user)
        rest = [m for m in circle['members'] if m != user['user_id']]
        if not rest:
            await db.circles.delete_one({'id': circle_id})
            await db.circle_nudges.delete_many({'circle': circle_id})
        else:
            await db.circles.update_one({'id': circle_id}, {'$pull': {'members': user['user_id']},
                                                            '$set': {'owner': circle['owner'] if circle['owner'] != user['user_id'] else rest[0]}})
        return Data(data={'ok': True})

    @router.post('/circles/{circle_id}/nudge', response_model=Data)
    async def nudge(circle_id: str, body: Nudge, user=Depends(current_user)):
        circle = await owned(circle_id, user)
        if body.member_id == user['user_id'] or body.member_id not in circle['members']:
            raise HTTPException(422, 'Anggota tidak valid.')
        settings = await db.settings.find_one({'user_id': user['user_id']}, {'_id': 0, 'timezone': 1})
        day = local_today((settings or {}).get('timezone'))
        try:
            # One gentle nudge per person per day: a reminder, never spam.
            await db.circle_nudges.insert_one({'circle': circle_id, 'from': user['user_id'], 'to': body.member_id, 'date': day,
                                               'created_at': datetime.now(timezone.utc).isoformat()})
        except DuplicateKeyError:
            raise HTTPException(409, 'Sudah diingatkan hari ini.')
        try:
            await send_push([body.member_id], {'title': circle['name'], 'message': f'{first_name(user.get("name"))} mendoakanmu dan mengajak salat tepat waktu 🤍',
                                               'screen': 'circle'}, idempotency_key=f'nudge:{circle_id}:{user["user_id"]}:{body.member_id}:{day}')
        except Exception:
            pass  # The nudge is recorded; delivery is best effort.
        return Data(data={'ok': True})
