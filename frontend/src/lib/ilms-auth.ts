export const ilmsSpecies = ["Cattle", "Poultry", "Sheep", "Goats", "Other approved livestock"] as const;
export const plateauLgas = ["Barkin Ladi", "Bassa", "Bokkos", "Jos East", "Jos North", "Jos South", "Kanam", "Kanke", "Langtang North", "Langtang South", "Mangu", "Mikang", "Pankshin", "Qua'an Pan", "Riyom", "Shendam", "Wase"] as const;
export type IlmsSpecies = typeof ilmsSpecies[number];
export type PublicRole = "livestock-farmer" | "crop-farmer";
export type InstitutionalRole = "market-partner" | "extension-worker" | "lpres-admin";
export type IlmsRole = PublicRole | InstitutionalRole;
export type IlmsDomainRole = "health" | "supervisor" | "value" | "coordinator" | "security" | "admin";
export type IlmsSession = {
  id: string; fullName: string; phone: string; role: IlmsRole;
  farmName?: string; farmId?: string; state?: string; lga?: string; community?: string;
  language?: string; species: IlmsSpecies[]; onboardingComplete: boolean;
  organization?: string; domainRole?: IlmsDomainRole; permissions?: string[]; jurisdiction?: string[];
};
type Account = IlmsSession & { salt: string; verifier: string; active: boolean };
type Invite = { code: string; phone: string; role: InstitutionalRole; domainRole?: IlmsDomainRole; organization: string; permissions: string[]; jurisdiction: string[]; expiresAt: number };
export type FarmSetup = { farmName?: string; state: string; lga: string; community: string; language: "English"; species: IlmsSpecies[] };
type Credentials = { phone: string; password: string };
type Registration = Credentials & { fullName: string; role: PublicRole; acceptedPrivacy: boolean; };
type InvitationAcceptance = Credentials & { fullName: string; code: string; acceptedPrivacy: boolean };
type StoredData = { accounts: Account[]; invites: Invite[] };
const DATA_KEY = "lpres.ilms.accounts.v1";
const SESSION_KEY = "lpres.ilms.session.v1";
const roleNames: Record<IlmsRole, string> = {
  "livestock-farmer": "Livestock farmer", "crop-farmer": "Crop farmer",
  "market-partner": "Market partner", "extension-worker": "Extension worker", "lpres-admin": "L-PRES staff",
};
export const ilmsRoleName = (role: IlmsRole) => roleNames[role];
const data = (): StoredData => {
  const raw = window.localStorage.getItem(DATA_KEY);
  return raw ? JSON.parse(raw) as StoredData : { accounts: [], invites: [] };
};
const persist = (value: StoredData) => window.localStorage.setItem(DATA_KEY, JSON.stringify(value));
const phoneNumber = (phone: string) => phone.trim().replace(/[\s()\-]/g, "").replace(/^(?:\+234|234)/, "0");
const validPhone = (phone: string) => /^0[789][01]\d{8}$/.test(phone);
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const encode = (value: string) => new TextEncoder().encode(value);

async function passwordVerifier(password: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: encode(salt), hash: "SHA-256", iterations: 600000 }, key, 256)));
}

function toSession(account: Account): IlmsSession {
  const { id, fullName, phone, role, farmName, farmId, state, lga, community, language, species, onboardingComplete, organization, domainRole, permissions, jurisdiction } = account;
  return { id, fullName, phone, role, farmName, farmId, state, lga, community, language, species, onboardingComplete, organization, domainRole, permissions, jurisdiction };
}

export function getIlmsSession(): IlmsSession | null {
  if (typeof window === "undefined") return null;
  try {
    const id = window.sessionStorage.getItem(SESSION_KEY);
    if (!id) return null;
    const account = data().accounts.find(account => account.id === id && account.active);
    return account ? toSession(account) : null;
  } catch { return null; }
}
export function signOutIlms() { window.sessionStorage.removeItem(SESSION_KEY); }
export const ilmsEntry = (session: IlmsSession) => session.onboardingComplete ? "/workspace" : "/onboarding";

function recordSession(account: Account): IlmsSession {
  window.sessionStorage.setItem(SESSION_KEY, account.id);
  return toSession(account);
}

async function accountFrom(input: { fullName: string; phone: string; password: string; acceptedPrivacy: boolean }, role: IlmsRole): Promise<Account> {
  const fullName = input.fullName.trim();
  const phone = phoneNumber(input.phone);
  if (fullName.length < 2 || fullName.length > 100) throw new Error("Enter a name between 2 and 100 characters.");
  if (!validPhone(phone)) throw new Error("Enter a valid Nigerian mobile number.");
  if (input.password.length < 8 || input.password.length > 128) throw new Error("Use a password between 8 and 128 characters.");
  if (!input.acceptedPrivacy) throw new Error("Read and acknowledge the privacy notice to continue.");
  if (data().accounts.some(account => account.phone === phone)) throw new Error("This phone number already has an account. Sign in instead.");
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { id: crypto.randomUUID(), fullName, phone, role, species: [], onboardingComplete: role !== "livestock-farmer" && role !== "crop-farmer", verifier: await passwordVerifier(input.password, salt), salt, active: true };
}

/**
 * Temporary browser adapter. Its data is isolated to this browser, not an identity authority.
 * Replace the service and session reader together with server sessions and enforced permissions
 * before accepting real credentials or institutional records.
 */
export const ilmsAuth = {
  async register(input: Registration): Promise<IlmsSession> {
    if (input.role !== "livestock-farmer" && input.role !== "crop-farmer") throw new Error("Organization accounts require an invitation.");
    const account = await accountFrom(input, input.role);
    const state = data();
    if (state.accounts.some(item => item.phone === account.phone)) throw new Error("This phone number already has an account. Sign in instead.");
    persist({ ...state, accounts: [...state.accounts, account] });
    return recordSession(account);
  },
  async login(input: Credentials): Promise<IlmsSession> {
    const account = data().accounts.find(item => item.phone === phoneNumber(input.phone));
    const verifier = await passwordVerifier(input.password, account?.salt ?? "ilms-no-matching-account");
    if (!account?.active || verifier !== account.verifier) throw new Error("The phone number or password is incorrect.");
    return recordSession(account);
  },
  async invite(input: Omit<Invite, "code" | "expiresAt">): Promise<{ code: string; expiresAt: number }> {
    const session = getIlmsSession();
    if (session?.role !== "lpres-admin" || !session.permissions?.includes("manage-accounts")) throw new Error("You do not have access to invite accounts.");
    const phone = phoneNumber(input.phone);
    const organization = input.organization.trim();
    if (!validPhone(phone) || !organization) throw new Error("Enter an organization and a valid Nigerian mobile number.");
    if (!["market-partner", "extension-worker", "lpres-admin"].includes(input.role)) throw new Error("Select an eligible account type.");
    if (input.role === "lpres-admin" && (!input.domainRole || !["health", "supervisor", "value", "coordinator", "security", "admin"].includes(input.domainRole))) throw new Error("Select a staff responsibility.");
    if (input.role !== "lpres-admin" && input.domainRole) throw new Error("Staff responsibilities are only available on L-PRES staff accounts.");
    if (input.role === "lpres-admin" && session.domainRole !== "admin") throw new Error("Only an account administrator can assign staff responsibilities.");
    if (input.permissions.some(permission => !session.permissions?.includes(permission))) throw new Error("You cannot grant a permission you do not hold.");
    if (input.jurisdiction.some(lga => !(plateauLgas as readonly string[]).includes(lga))) throw new Error("Select a valid Plateau State jurisdiction.");
    if (session.jurisdiction?.length && (!input.jurisdiction.length || input.jurisdiction.some(lga => !session.jurisdiction?.includes(lga)))) throw new Error("Select a jurisdiction within your authorized area.");
    const state = data();
    if (state.accounts.some(account => account.phone === phone)) throw new Error("An account already exists for this phone number.");
    const code = crypto.randomUUID();
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
    persist({ ...state, invites: [...state.invites, { ...input, organization, phone, code, expiresAt }] });
    return { code, expiresAt };
  },
  async acceptInvite(input: InvitationAcceptance): Promise<IlmsSession> {
    const code = input.code.trim();
    const invite = data().invites.find(item => item.code === code && item.phone === phoneNumber(input.phone) && item.expiresAt > Date.now());
    if (!invite) throw new Error("This invitation is invalid or has expired. Ask your L-PRES contact for a new invitation.");
    const account = await accountFrom(input, invite.role);
    const assigned = { ...account, organization: invite.organization, domainRole: invite.domainRole, permissions: invite.permissions, jurisdiction: invite.jurisdiction };
    const latest = data();
    if (!latest.invites.some(item => item.code === code && item.expiresAt > Date.now()) || latest.accounts.some(item => item.phone === assigned.phone)) throw new Error("This invitation can no longer be used.");
    persist({ accounts: [...latest.accounts, assigned], invites: latest.invites.filter(item => item.code !== code) });
    return recordSession(assigned);
  },
  async saveFarm(input: FarmSetup, activateLivestock = false): Promise<IlmsSession> {
    const current = getIlmsSession();
    if (!current || (current.role !== "livestock-farmer" && current.role !== "crop-farmer")) throw new Error("Sign in with a farmer account to update this information.");
    const role = activateLivestock ? "livestock-farmer" : current.role;
    const isLivestock = role === "livestock-farmer";
    const farmName = input.farmName?.trim();
    const community = input.community.trim();
    if (input.state !== "Plateau" || !(plateauLgas as readonly string[]).includes(input.lga) || !community || community.length > 100) throw new Error("Select your local government area and enter your community.");
    const species = Array.from(new Set(input.species));
    if (species.some(species => !ilmsSpecies.includes(species))) throw new Error("Select a supported livestock species.");
    if (isLivestock && (!farmName || farmName.length > 100 || !species.length)) throw new Error("Enter your farm name and select at least one livestock species.");
    if (input.language !== "English") throw new Error("Select a supported language.");
    const state = data();
    const account = state.accounts.find(item => item.id === current.id && item.active);
    if (!account) throw new Error("Your account is no longer available.");
    const updated: Account = { ...account, ...input, role, community, farmName: isLivestock ? farmName : undefined, farmId: isLivestock ? account.farmId ?? "farm-" + account.id : undefined, species: isLivestock ? species : [], onboardingComplete: true };
    persist({ ...state, accounts: state.accounts.map(item => item.id === updated.id ? updated : item) });
    return toSession(updated);
  },
  async listAccounts(): Promise<Array<IlmsSession & { active: boolean }>> {
    const session = getIlmsSession();
    if (session?.role !== "lpres-admin" || !session.permissions?.includes("manage-accounts")) throw new Error("You do not have access to manage accounts.");
    return data().accounts.filter(account => !session.jurisdiction?.length || (!!account.lga && session.jurisdiction.includes(account.lga)) || Boolean(account.jurisdiction?.length && account.jurisdiction.every(lga => session.jurisdiction?.includes(lga))))
      .map(account => ({ ...toSession(account), active: account.active }));
  },
  async setAccountActive(id: string, active: boolean): Promise<void> {
    const session = getIlmsSession();
    if (!session || session.id === id) throw new Error("You cannot change your own account access.");
    const target = (await ilmsAuth.listAccounts()).find(account => account.id === id);
    if (!target) throw new Error("This account is outside your authorized scope.");
    if (target.role === "lpres-admin" && session.domainRole !== "admin") throw new Error("Only an account administrator can change staff access.");
    const state = data();
    persist({ ...state, accounts: state.accounts.map(account => account.id === id ? { ...account, active } : account) });
  },
  async updateManagedScope(id: string, area: string, role?: IlmsDomainRole): Promise<void> {
    const manager = getIlmsSession();
    if (manager?.domainRole !== "admin" || !manager.permissions?.includes("manage-accounts") || manager.id === id) throw new Error("Only a separate account administrator can change account assignments.");
    const target = (await ilmsAuth.listAccounts()).find(account => account.id === id);
    if (!target || !["market-partner", "extension-worker", "lpres-admin"].includes(target.role)) throw new Error("Choose an institutional account in your scope.");
    if (!(plateauLgas as readonly string[]).includes(area) || manager.jurisdiction?.length && !manager.jurisdiction.includes(area)) throw new Error("Choose a jurisdiction within your authorization.");
    if (target.role === "lpres-admin" && (!role || !["health","supervisor","value","coordinator","security","admin"].includes(role))) throw new Error("Select an authorized staff responsibility.");
    if (target.role === "lpres-admin" && target.domainRole === "admin" && role !== "admin") throw new Error("Remove account delegation through the designated governance process before reassigning the administrator.");
    if (role === "admin" && target.domainRole !== "admin") throw new Error("Administrator delegation cannot be granted by this form.");
    const state = data();
    persist({...state,accounts:state.accounts.map(x=>x.id===id?{...x,jurisdiction:[area],lga:undefined,domainRole:x.role==="lpres-admin"?role:undefined}:x)});
  },
  async updateProfile(fullName: string): Promise<IlmsSession> {
    const session = getIlmsSession();
    const name = fullName.trim();
    if (!session || !session.onboardingComplete) throw new Error("Sign in to update your profile.");
    if (name.length < 2 || name.length > 100) throw new Error("Enter a name between 2 and 100 characters.");
    const state = data();
    const account = state.accounts.find(item => item.id === session.id && item.active);
    if (!account) throw new Error("Your account is no longer available.");
    const updated = { ...account, fullName: name };
    persist({ ...state, accounts: state.accounts.map(item => item.id === updated.id ? updated : item) });
    return toSession(updated);
  },
};
