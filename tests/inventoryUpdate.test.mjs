import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_ITEM,
  buildUpdateItemPayload,
  computeCaseCount,
  mergeUpdatedInventoryItem,
  reduceInventoryForm,
  submitInventoryUpdate,
} from "../utils/inventoryUpdate.js";

function createTestHarness(initialState, initialInventory) {
  let state = { ...initialState };
  let inventory = { ...initialInventory };
  let closedEditModal = false;
  let status = { loading: false, success: "", error: "" };

  const dispatch = (action) => {
    state = reduceInventoryForm(state, action);
  };

  const changeData = (updater) => {
    inventory = typeof updater === "function" ? updater(inventory) : updater;
  };

  const closeUpdateItem = () => {
    closedEditModal = true;
    dispatch({ type: "reset" });
  };

  const setStatusLoading = () => {
    status = { loading: true, success: "", error: "" };
  };

  const setStatusSuccess = (msg) => {
    status = { loading: false, success: msg, error: "" };
  };

  const setStatusError = (msg) => {
    status = { loading: false, success: "", error: msg };
  };

  return {
    getState: () => state,
    getInventory: () => inventory,
    isEditModalClosed: () => closedEditModal,
    getStatus: () => status,
    deps: {
      server: "http://localhost:3000",
      authToken: "test-token",
      dispatch,
      changeData,
      closeUpdateItem,
      setStatusLoading,
      setStatusSuccess,
      setStatusError,
    },
  };
}

const SAMPLE_SELECTED_ITEM = {
  barcode: "012345",
  itemName: "Oat Milk",
  count: 10,
  packSize: 6,
  categoryName: { dairy: "dairy" },
  lowStock: 5,
  displayPublic: true,
  defaultCart: false,
  grabnGoDefaultCart: false,
};

const SAMPLE_INVENTORY = {
  "012345": {
    barcode: "012345",
    itemName: "Oat Milk",
    count: 10,
    packSize: 6,
    caseCount: 1.67,
    categoryName: ["dairy"],
    lowStock: 5,
    displayPublic: true,
    defaultCart: false,
    grabnGoDefaultCart: false,
  },
  "999999": {
    barcode: "999999",
    itemName: "Rice",
    count: 20,
    packSize: 1,
    caseCount: null,
    categoryName: ["grains"],
    lowStock: 5,
    displayPublic: true,
    defaultCart: true,
    grabnGoDefaultCart: false,
  },
};

test("preserveSelection keeps selected item and updates Current Quantity in Stock immediately (#267)", async () => {
  const harness = createTestHarness(SAMPLE_SELECTED_ITEM, SAMPLE_INVENTORY);
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({ message: "success" }),
    };
  };

  const beforeSnapshot = { ...harness.getState() };
  const result = await submitInventoryUpdate({
    ...harness.deps,
    fetchImpl,
    state: harness.getState(),
    options: { count: 25, preserveSelection: true },
  });

  assert.deepEqual(result, { ok: true, count: 25 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "http://localhost:3000/api/inventory/UpdateItem");
  assert.equal(requests[0].body.barcode, "012345");
  assert.equal(requests[0].body.count, 25);

  // Selected item remains active with updated count instead of resetting to EMPTY_ITEM
  assert.equal(harness.getState().barcode, "012345");
  assert.equal(harness.getState().itemName, "Oat Milk");
  assert.equal(harness.getState().packSize, 6);
  assert.equal(harness.getState().count, 25);
  assert.equal(harness.isEditModalClosed(), false);

  // Original snapshot object was not mutated in place
  assert.equal(beforeSnapshot.count, 10);
  assert.equal(beforeSnapshot.barcode, "012345");

  // Underlying inventory table dataState stays in sync
  assert.equal(harness.getInventory()["012345"].count, 25);
  assert.equal(harness.getInventory()["012345"].caseCount, 4.17);
  assert.equal(harness.getInventory()["999999"].count, 20);
});

test("consecutive updates on the same selected item work without reselecting", async () => {
  const harness = createTestHarness(SAMPLE_SELECTED_ITEM, SAMPLE_INVENTORY);
  const sentBodies = [];
  const fetchImpl = async (_url, init) => {
    sentBodies.push(JSON.parse(init.body));
    return {
      ok: true,
      status: 200,
      json: async () => ({ message: "success" }),
    };
  };

  const first = await submitInventoryUpdate({
    ...harness.deps,
    fetchImpl,
    state: harness.getState(),
    options: { count: 18, preserveSelection: true },
  });
  assert.deepEqual(first, { ok: true, count: 18 });
  assert.equal(harness.getState().count, 18);
  assert.equal(harness.getState().barcode, "012345");

  const second = await submitInventoryUpdate({
    ...harness.deps,
    fetchImpl,
    state: harness.getState(),
    options: { count: 24, preserveSelection: true },
  });
  assert.deepEqual(second, { ok: true, count: 24 });
  assert.equal(sentBodies[1].barcode, "012345");
  assert.equal(sentBodies[1].count, 24);
  assert.equal(harness.getState().count, 24);
  assert.equal(harness.getInventory()["012345"].count, 24);
  assert.equal(harness.getInventory()["012345"].caseCount, 4);
});

test("failed API response or network error does not falsely update count or clear selection", async () => {
  const harness = createTestHarness(SAMPLE_SELECTED_ITEM, SAMPLE_INVENTORY);

  const errorFetch = async () => ({
    ok: false,
    status: 500,
    json: async () => ({ error: "error writing update to inventory database" }),
  });

  const apiFail = await submitInventoryUpdate({
    ...harness.deps,
    fetchImpl: errorFetch,
    state: harness.getState(),
    options: { count: 40, preserveSelection: true },
  });

  assert.equal(apiFail.ok, false);
  assert.equal(harness.getStatus().error, "error writing update to inventory database");
  assert.equal(harness.getState().count, 10);
  assert.equal(harness.getState().barcode, "012345");
  assert.equal(harness.getInventory()["012345"].count, 10);

  const networkFail = await submitInventoryUpdate({
    ...harness.deps,
    fetchImpl: async () => {
      throw new Error("Network disconnected");
    },
    state: harness.getState(),
    options: { count: 40, preserveSelection: true },
  });

  assert.equal(networkFail.ok, false);
  assert.equal(harness.getStatus().error, "Network disconnected");
  assert.equal(harness.getState().count, 10);
  assert.equal(harness.getState().barcode, "012345");
  assert.equal(harness.getInventory()["012345"].count, 10);
});

test("updating quantity to 0 preserves 0 instead of clearing or treating as falsy", async () => {
  const harness = createTestHarness(SAMPLE_SELECTED_ITEM, SAMPLE_INVENTORY);
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ message: "success" }),
  });

  const result = await submitInventoryUpdate({
    ...harness.deps,
    fetchImpl,
    state: harness.getState(),
    options: { count: 0, preserveSelection: true },
  });

  assert.deepEqual(result, { ok: true, count: 0 });
  assert.strictEqual(harness.getState().count, 0);
  assert.strictEqual(harness.getInventory()["012345"].count, 0);
  assert.strictEqual(harness.getInventory()["012345"].caseCount, 0);
});

test("updateItemCount ignores stale updates if user switched items or closed modal", () => {
  const switchedState = { ...SAMPLE_SELECTED_ITEM, barcode: "999999", count: 20 };
  const afterStale = reduceInventoryForm(switchedState, {
    type: "updateItemCount",
    barcode: "012345",
    value: 99,
  });
  assert.equal(afterStale.count, 20);
  assert.equal(afterStale.barcode, "999999");

  const afterReset = reduceInventoryForm(EMPTY_ITEM, {
    type: "updateItemCount",
    barcode: "012345",
    value: 99,
  });
  assert.equal(afterReset.count, "");
});

test("Edit Item modal submit still multiplies by packSize when packOption is packs and closes modal", async () => {
  const harness = createTestHarness(
    { ...SAMPLE_SELECTED_ITEM, count: 3, packSize: 6 },
    SAMPLE_INVENTORY
  );
  let sentBody = null;
  const fetchImpl = async (_url, init) => {
    sentBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ message: "success" }),
    };
  };

  const result = await submitInventoryUpdate({
    ...harness.deps,
    fetchImpl,
    state: harness.getState(),
    options: { packOption: "packs" },
  });

  assert.deepEqual(result, { ok: true, count: 18 });
  assert.equal(sentBody.count, 18);
  assert.equal(harness.isEditModalClosed(), true);
  assert.deepEqual(harness.getState(), EMPTY_ITEM);
  assert.equal(harness.getInventory()["012345"].count, 18);
  assert.equal(harness.getInventory()["012345"].caseCount, 3);
});

test("computeCaseCount and mergeUpdatedInventoryItem handle edge cases cleanly", () => {
  assert.equal(computeCaseCount(10, 1), null);
  assert.equal(computeCaseCount(-5, 6), 0);
  assert.equal(computeCaseCount(10, 6), 1.67);

  // Does not populate an empty map before initial inventory load completes
  assert.deepEqual(mergeUpdatedInventoryItem({}, { barcode: "012345", count: 5 }), {});

  // Preserves existing categoryName when payload omits categoryName
  const payload = buildUpdateItemPayload({
    ...SAMPLE_SELECTED_ITEM,
    categoryName: {},
  });
  assert.equal(payload.categoryName, undefined);
  const updated = mergeUpdatedInventoryItem(SAMPLE_INVENTORY, payload);
  assert.deepEqual(updated["012345"].categoryName, ["dairy"]);
});
