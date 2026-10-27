export interface DistrictRecord {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  _count: { branches: number };
}

export interface BranchRecord {
  id: string;
  name: string;
  districtId: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  district: { id: string; name: string; status: string; createdAt: Date; updatedAt: Date };
  _count: { users: number };
}

export interface StockLocationRecord {
  id: string;
  name: string;
  address: string | null;
  contactInfo: string | null;
  branchId: string | null;
  merchantId: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Districts, branches and stock locations (moved from gebeya/src/app/api/districts, branches). */
export interface OrganizationStore {
  listDistricts(): Promise<DistrictRecord[]>;
  findDistrict(id: string): Promise<{ id: string; name: string } | null>;
  /** Throws DuplicateNameError for a taken name. */
  createDistrict(data: { name: string; status: string }): Promise<DistrictRecord>;
  updateDistrict(id: string, data: { name: string; status?: string }): Promise<DistrictRecord>;
  deleteDistrict(id: string): Promise<void>;

  listBranches(districtId?: string): Promise<BranchRecord[]>;
  createBranch(data: { name: string; districtId: string; status: string }): Promise<BranchRecord>;
  updateBranch(
    id: string,
    data: { name: string; districtId?: string; status?: string },
  ): Promise<BranchRecord>;
  deleteBranch(id: string): Promise<void>;
  /** Creates one branch; false when the name already exists in the district. */
  tryCreateBranch(data: { name: string; districtId: string; status: string }): Promise<boolean>;

  listStockLocations(merchantId: string | null): Promise<Array<StockLocationRecord & { branch: unknown }>>;
  findStockLocation(id: string): Promise<StockLocationRecord | null>;
}
export const ORGANIZATION_STORE = Symbol('OrganizationStore');

/** A unique name is already taken (P2002). */
export class DuplicateNameError extends Error {}
