const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
export const companyOwnerUid = env?.VITE_LIARE_COMPANY_OWNER_UID?.trim();
