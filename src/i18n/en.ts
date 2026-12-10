export interface TranslationSet {
  brandTitle: string;
  brandSubtitle: string;
  simulatedBadge: string;
  navLive: string;
  navInventory: string;
  navOrders: string;
  kpiDelivered: string;
  kpiReroutes: string;
  kpiTimeSaved: string;
  kpiLives: string;
  kpiAlert: string;
  modeLiveAi: string;
  modeDemo: string;
  lowBandwidth: string;
  highContrast: string;
  resetSim: string;
  roleLabel: string;
  triggerFlood: string;
  triggerOutage: string;
  triggerBridge: string;
  agentFeedTitle: string;
  agentFeedSub: string;
  awaitingApproval: string;
  approveExecute: string;
  override: string;
  cancel: string;
  confirmOverride: string;
  inventoryTitle: string;
  createOrderTitle: string;
  submitOrder: string;
  ordersTitle: string;
  exportCsv: string;
  weatherTitle: string;
  weatherUnavailable: string;
  viewerReadOnlyNotice: string;
  whyWarehouse: string;
  whyTruck: string;
  whyRoute: string;
  hazardAvoided: string;
  supplyFulfilled: string;
  tradeOffSelected: string;
}

export const en: TranslationSet = {
  brandTitle: 'RELIEFMESH AI',
  brandSubtitle: 'EMERGENCY RESPONSE NETWORK',
  simulatedBadge: 'SIMULATED TELEMETRY',
  navLive: 'LIVE OPERATIONS',
  navInventory: 'INVENTORY & SUPPLIERS',
  navOrders: 'RELIEF ORDERS',
  kpiDelivered: 'SUPPLIES DELIVERED',
  kpiReroutes: 'ACTIVE REROUTES',
  kpiTimeSaved: 'TIME SAVED',
  kpiLives: 'LIVES REACHED',
  kpiAlert: 'ALERT LEVEL',
  modeLiveAi: 'LIVE AI',
  modeDemo: 'OFFLINE DEMO',
  lowBandwidth: 'LOW-BW',
  highContrast: 'CONTRAST',
  resetSim: 'RESET',
  roleLabel: 'ROLE',
  triggerFlood: 'Trigger Flash Flood',
  triggerOutage: 'Warehouse Power Outage',
  triggerBridge: 'Bridge Collapse',
  agentFeedTitle: 'MULTI-AGENT COORDINATION',
  agentFeedSub: '4-STEP SEQUENTIAL PIPELINE',
  awaitingApproval: 'HUMAN APPROVAL REQUIRED',
  approveExecute: 'Approve & Execute Reroute',
  override: 'Controlled Override',
  cancel: 'Cancel',
  confirmOverride: 'Confirm Safe Override',
  inventoryTitle: 'REGIONAL WAREHOUSES & SUPPLIERS',
  createOrderTitle: 'CREATE EMERGENCY RELIEF ORDER',
  submitOrder: 'Dispatch 4-Agent Pipeline',
  ordersTitle: 'RELIEF ORDERS & AUDIT LOG',
  exportCsv: 'EXPORT CSV',
  weatherTitle: 'VIJAYAWADA WEATHER',
  weatherUnavailable: 'WEATHER DATA UNAVAILABLE',
  viewerReadOnlyNotice: 'Read-only Viewer role active. Switch to Dispatcher or Admin to execute actions.',
  whyWarehouse: 'SUPPLIER SELECTION',
  whyTruck: 'VEHICLE ASSIGNMENT',
  whyRoute: 'SAFE CORRIDOR',
  hazardAvoided: 'HAZARD AVOIDED',
  supplyFulfilled: 'CARGO ALLOCATED',
  tradeOffSelected: 'TRADE-OFF',
};
