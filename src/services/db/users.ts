import {
  equalTo,
  get,
  onValue,
  orderByChild,
  query,
  ref,
  remove,
  set,
  update,
  type Unsubscribe,
} from 'firebase/database';
import type { User } from 'firebase/auth';
import { rtdb } from '../../lib/firebase';
import { generateFriendCode, stripUndefined } from '../../lib/format';
import type { FriendRecord, FriendRequest, RoomInvite, UserProfile } from '../../types/tcg';

export async function syncUserProfile(user: User): Promise<UserProfile> {
  const userRef = ref(rtdb, `users/${user.uid}`);
  const snap = await get(userRef);
  const now = Date.now();
  const email = user.email || '';
  const displayName = user.displayName || email.split('@')[0] || 'Duelista';

  if (snap.exists()) {
    const existing = snap.val() as UserProfile;
    const updated: UserProfile = {
      ...existing,
      uid: user.uid,
      displayName,
      email,
      emailLower: email.toLowerCase(),
      photoURL: user.photoURL || existing.photoURL || null,
      friendCode: existing.friendCode || generateFriendCode(user.uid),
      lastSeenAt: now,
    };
    await update(userRef, stripUndefined(updated));
    return updated;
  }

  const profile: UserProfile = {
    uid: user.uid,
    displayName,
    email,
    emailLower: email.toLowerCase(),
    photoURL: user.photoURL || null,
    friendCode: generateFriendCode(user.uid),
    createdAt: now,
    lastSeenAt: now,
  };
  await set(userRef, stripUndefined(profile));
  return profile;
}

export async function findUserByEmailOrCode(rawInput: string): Promise<UserProfile | null> {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const usersRef = ref(rtdb, 'users');

  if (trimmed.includes('@')) {
    const q = query(usersRef, orderByChild('emailLower'), equalTo(trimmed.toLowerCase()));
    const snap = await get(q);
    if (snap.exists()) {
      const val = snap.val() as Record<string, UserProfile>;
      const first = Object.values(val)[0];
      return first || null;
    }
    return null;
  }

  const normalizedCode = trimmed.toUpperCase().startsWith('TCG-')
    ? trimmed.toUpperCase()
    : `TCG-${trimmed.toUpperCase()}`;
  const q = query(usersRef, orderByChild('friendCode'), equalTo(normalizedCode));
  const snap = await get(q);
  if (snap.exists()) {
    const val = snap.val() as Record<string, UserProfile>;
    const first = Object.values(val)[0];
    return first || null;
  }
  return null;
}

export async function sendFriendRequest(me: UserProfile, target: UserProfile): Promise<void> {
  if (me.uid === target.uid) {
    throw new Error('No podés agregarte a vos mismo.');
  }

  const existingFriend = await get(ref(rtdb, `friends/${me.uid}/${target.uid}`));
  if (existingFriend.exists()) {
    throw new Error(`${target.displayName} ya está en tu lista de amigos.`);
  }

  const payload: FriendRequest = {
    fromUid: me.uid,
    fromName: me.displayName,
    fromEmail: me.email,
    fromPhoto: me.photoURL,
    createdAt: Date.now(),
  };

  await set(ref(rtdb, `friendRequests/${target.uid}/${me.uid}`), stripUndefined(payload));
}

export async function acceptFriendRequest(me: UserProfile, req: FriendRequest): Promise<void> {
  const now = Date.now();
  const friendForMe: FriendRecord = {
    uid: req.fromUid,
    displayName: req.fromName,
    email: req.fromEmail,
    photoURL: req.fromPhoto,
    addedAt: now,
  };
  const meForFriend: FriendRecord = {
    uid: me.uid,
    displayName: me.displayName,
    email: me.email,
    photoURL: me.photoURL,
    addedAt: now,
  };

  await Promise.all([
    set(ref(rtdb, `friends/${me.uid}/${req.fromUid}`), stripUndefined(friendForMe)),
    set(ref(rtdb, `friends/${req.fromUid}/${me.uid}`), stripUndefined(meForFriend)),
    remove(ref(rtdb, `friendRequests/${me.uid}/${req.fromUid}`)),
  ]);
}

export async function rejectFriendRequest(myUid: string, fromUid: string): Promise<void> {
  await remove(ref(rtdb, `friendRequests/${myUid}/${fromUid}`));
}

export async function removeFriend(myUid: string, friendUid: string): Promise<void> {
  await Promise.all([
    remove(ref(rtdb, `friends/${myUid}/${friendUid}`)),
    remove(ref(rtdb, `friends/${friendUid}/${myUid}`)),
  ]);
}

export function subscribeFriends(uid: string, cb: (friends: FriendRecord[]) => void): Unsubscribe {
  return onValue(ref(rtdb, `friends/${uid}`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const list = Object.values(snap.val() as Record<string, FriendRecord>).sort((a, b) =>
      a.displayName.localeCompare(b.displayName)
    );
    cb(list);
  });
}

export function subscribeFriendRequests(
  uid: string,
  cb: (requests: FriendRequest[]) => void
): Unsubscribe {
  return onValue(ref(rtdb, `friendRequests/${uid}`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const list = Object.values(snap.val() as Record<string, FriendRequest>).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    cb(list);
  });
}

export function subscribeRoomInvites(
  uid: string,
  cb: (invites: RoomInvite[]) => void
): Unsubscribe {
  return onValue(ref(rtdb, `roomInvites/${uid}`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const list = Object.values(snap.val() as Record<string, RoomInvite>).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    cb(list);
  });
}

export async function dismissRoomInvite(uid: string, gameId: string): Promise<void> {
  await remove(ref(rtdb, `roomInvites/${uid}/${gameId}`));
}

export async function fetchSocialBundleOnce(uid: string): Promise<{
  friends: FriendRecord[];
  friendRequests: FriendRequest[];
  roomInvites: RoomInvite[];
}> {
  const [fSnap, rSnap, iSnap] = await Promise.all([
    get(ref(rtdb, `friends/${uid}`)),
    get(ref(rtdb, `friendRequests/${uid}`)),
    get(ref(rtdb, `roomInvites/${uid}`)),
  ]);

  const friends = fSnap.exists()
    ? Object.values(fSnap.val() as Record<string, FriendRecord>).sort((a, b) =>
        a.displayName.localeCompare(b.displayName)
      )
    : [];
  const friendRequests = rSnap.exists()
    ? Object.values(rSnap.val() as Record<string, FriendRequest>).sort(
        (a, b) => b.createdAt - a.createdAt
      )
    : [];
  const roomInvites = iSnap.exists()
    ? Object.values(iSnap.val() as Record<string, RoomInvite>).sort(
        (a, b) => b.createdAt - a.createdAt
      )
    : [];

  return { friends, friendRequests, roomInvites };
}
