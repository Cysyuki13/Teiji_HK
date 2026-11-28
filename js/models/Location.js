export class Location {
  constructor({ name, lat = null, lng = null, stopId = null, address = null, source = null, score = null, aliases = null } = {}) {
    if (!name) throw new Error('Location requires a name');
    this.name = name;
    this.lat = lat != null ? Number(lat) : null;
    this.lng = lng != null ? Number(lng) : null;
    this.stopId = stopId;
    this.address = address;
    this.source = source;
    // 官方（如地政總署 ALS）比對分數，只用於排序，不寫入行程資料
    this.score = score != null ? Number(score) : null;
    // 其他語言／別名（例如「旺角 Mong Kok」、英文大廈名），只用於搜尋排序
    this.aliases = Array.isArray(aliases) ? aliases.filter(Boolean) : null;
  }

  get hasCoords() {
    return Number.isFinite(this.lat) && Number.isFinite(this.lng);
  }

  static fromJSON(obj) {
    return new Location(obj);
  }

  toJSON() {
    return {
      name: this.name,
      lat: this.lat,
      lng: this.lng,
      stopId: this.stopId,
      address: this.address,
      source: this.source,
    };
  }

  distanceTo(other) {
    if (!this.hasCoords || !other?.hasCoords) return null;
    const R = 6371000;
    const rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(other.lat - this.lat);
    const dLng = rad(other.lng - this.lng);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(this.lat)) * Math.cos(rad(other.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
}
