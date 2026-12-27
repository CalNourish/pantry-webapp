export const EMPTY_ITEM = {
  itemName: "",
  barcode: "",
  count: "",
  packSize: "",
  categoryName: {},
  lowStock: "",
  displayPublic: true,
  defaultCart: false,
  grabnGoDefaultCart: false,
};

export function computeCaseCount(count, packSize) {
  const parsedPackSize = parseInt(packSize, 10);
  const parsedCount = parseInt(count, 10);
  if (isNaN(parsedPackSize) || parsedPackSize <= 1) {
    return null;
  }
  if (isNaN(parsedCount) || parsedCount < 0) {
    return 0;
  }
  return Number((parsedCount / parsedPackSize).toFixed(2));
}

export function mergeUpdatedInventoryItem(inventoryMap, updatedItem) {
  if (
    !inventoryMap ||
    Object.keys(inventoryMap).length === 0 ||
    !updatedItem ||
    !updatedItem.barcode
  ) {
    return inventoryMap;
  }
  const barcode = String(updatedItem.barcode);
  const existing = inventoryMap[barcode] || {};
  const definedUpdates = {};
  Object.keys(updatedItem).forEach((key) => {
    if (updatedItem[key] !== undefined) {
      definedUpdates[key] = updatedItem[key];
    }
  });
  const merged = {
    ...existing,
    ...definedUpdates,
    barcode,
  };
  merged.caseCount = computeCaseCount(merged.count, merged.packSize);
  return {
    ...inventoryMap,
    [barcode]: merged,
  };
}

export function buildUpdateItemPayload(state, options = {}) {
  const barcode = state.barcode;
  const itemName = state.itemName;
  const packSize = state.packSize ? state.packSize : 1;
  const quantity =
    options.count !== undefined
      ? options.count
      : state.count * (options.packOption === "packs" ? packSize : 1);
  const lowStock = state.lowStock ? state.lowStock : -1;
  const categories =
    state.categoryName && Object.keys(state.categoryName).length
      ? Object.keys(state.categoryName)
      : undefined;
  const displayPublic = Boolean(state.displayPublic);
  const defaultCart = Boolean(state.defaultCart);
  const grabnGoDefaultCart = Boolean(state.grabnGoDefaultCart);

  return {
    barcode,
    itemName,
    packSize,
    count: quantity,
    lowStock,
    categoryName: categories,
    displayPublic,
    defaultCart,
    grabnGoDefaultCart,
  };
}

export function reduceInventoryForm(state, action) {
  switch (action.type) {
    case "reset":
      return EMPTY_ITEM;
    case "editItemName":
      return {
        ...state,
        itemName: action.value,
      };
    case "editItemBarcode":
      return {
        ...state,
        barcode: action.value,
      };
    case "editItemDisplayPublic":
      return {
        ...state,
        displayPublic: action.value,
      };
    case "editItemDefaultCart":
      return {
        ...state,
        defaultCart: action.value,
      };
    case "editItemGrabnGoDefaultCart":
      return {
        ...state,
        grabnGoDefaultCart: action.value,
      };
    case "editItemCount":
      return {
        ...state,
        count: parseInt(action.value, 10),
      };
    case "updateItemCount":
      if (action.barcode && String(state.barcode) !== String(action.barcode)) {
        return state;
      }
      return {
        ...state,
        count: action.value,
      };
    case "editItemPackSize":
      return {
        ...state,
        packSize: parseInt(action.value, 10),
      };
    case "editCategories":
      return {
        ...state,
        categoryName: action.value,
      };
    case "editItemLowStock":
      return {
        ...state,
        lowStock: action.value,
      };
    case "itemLookup":
      return {
        ...state,
        ...action.value,
      };
    default:
      return state;
  }
}

export async function submitInventoryUpdate({
  fetchImpl,
  server,
  authToken,
  state,
  options = {},
  dispatch,
  changeData,
  closeUpdateItem,
  setStatusLoading,
  setStatusSuccess,
  setStatusError,
}) {
  setStatusLoading();

  const payload = buildUpdateItemPayload(state, options);

  let response;
  try {
    response = await fetchImpl(`${server}/api/inventory/UpdateItem`, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: {
        "Content-Type": "application/json",
        Authorization: authToken,
      },
    });
  } catch (err) {
    const errorMsg =
      err && err.message ? err.message : "Failed to update item";
    setStatusError(errorMsg);
    return { ok: false, error: errorMsg };
  }

  let json = {};
  try {
    json = await response.json();
  } catch (_err) {
    json = {};
  }

  if (!response.ok || (json && json.error)) {
    const errorMsg =
      (json && json.error) ||
      `Request failed with status ${response.status}`;
    setStatusError(errorMsg);
    return { ok: false, error: errorMsg };
  }

  if (typeof changeData === "function") {
    changeData((prevData) => mergeUpdatedInventoryItem(prevData, payload));
  }

  if (options.preserveSelection) {
    dispatch({
      type: "updateItemCount",
      barcode: payload.barcode,
      value: payload.count,
    });
  } else {
    dispatch({ type: "reset" });
    closeUpdateItem();
  }

  setStatusSuccess(
    `successfully updated: ${payload.itemName} (${payload.barcode})`
  );
  return { ok: true, count: payload.count };
}
