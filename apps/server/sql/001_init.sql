-- Lets Meet 核心业务表初始化脚本（PostgreSQL）

CREATE TABLE IF NOT EXISTS rooms (
  code VARCHAR(12) PRIMARY KEY,
  title VARCHAR(64) NOT NULL,
  city_id VARCHAR(24) NOT NULL,
  strategy VARCHAR(24) NOT NULL DEFAULT 'fair',
  care_participant_id VARCHAR(64),
  scope VARCHAR(24) NOT NULL DEFAULT 'hotspots',
  creator_open_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days')
);

COMMENT ON TABLE rooms IS '多人约局公平中间点房间主表';
COMMENT ON COLUMN rooms.code IS '6位大写房间短码主键（用于微信群卡片分享）';
COMMENT ON COLUMN rooms.title IS '聚会房间标题';
COMMENT ON COLUMN rooms.city_id IS '城市标识（beijing / shanghai）';
COMMENT ON COLUMN rooms.strategy IS '公平计算策略（fair / min_total / care_someone）';
COMMENT ON COLUMN rooms.care_participant_id IS '照顾某人策略下被重点照顾的成员ID';
COMMENT ON COLUMN rooms.scope IS '候选点范围（hotspots / all_stations）';
COMMENT ON COLUMN rooms.creator_open_id IS '房间发起人的微信 OpenID';
COMMENT ON COLUMN rooms.created_at IS '房间创建时间';
COMMENT ON COLUMN rooms.updated_at IS '房间最近更新时间';
COMMENT ON COLUMN rooms.expires_at IS '房间自动过期清理时间';

-- 索引用途：按过期时间清理历史已过期房间
CREATE INDEX IF NOT EXISTS idx_rooms_expires_at ON rooms (expires_at);
COMMENT ON INDEX idx_rooms_expires_at IS '用于定期扫描并清理已过期聚会房间';

CREATE TABLE IF NOT EXISTS room_participants (
  id VARCHAR(64) PRIMARY KEY,
  room_code VARCHAR(12) NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  user_open_id VARCHAR(128),
  nickname VARCHAR(32) NOT NULL,
  avatar_color VARCHAR(32),
  origin_type VARCHAR(16) NOT NULL,
  station_id VARCHAR(64),
  origin_name VARCHAR(64) NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  travel_mode VARCHAR(16) NOT NULL DEFAULT 'transit',
  weight DOUBLE PRECISION,
  fuzzy_privacy BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE room_participants IS '聚会房间成员出发地配置表';
COMMENT ON COLUMN room_participants.id IS '成员记录唯一ID';
COMMENT ON COLUMN room_participants.room_code IS '所属房间短码外键';
COMMENT ON COLUMN room_participants.user_open_id IS '微信用户 OpenID（用于识别本人修改）';
COMMENT ON COLUMN room_participants.nickname IS '成员展示昵称';
COMMENT ON COLUMN room_participants.avatar_color IS '成员地图标记头像颜色HEX';
COMMENT ON COLUMN room_participants.origin_type IS '出发点类型（station 地铁站 / point 任意坐标）';
COMMENT ON COLUMN room_participants.station_id IS '关联地铁站点ID（origin_type 为 station 时有效）';
COMMENT ON COLUMN room_participants.origin_name IS '出发地展示名称（可为模糊商圈或地铁站名）';
COMMENT ON COLUMN room_participants.lat IS '出发地 GCJ-02 纬度';
COMMENT ON COLUMN room_participants.lng IS '出发地 GCJ-02 经度';
COMMENT ON COLUMN room_participants.travel_mode IS '出行方式（transit / taxi / cycling）';
COMMENT ON COLUMN room_participants.weight IS '成员耗时权重（照顾某人策略使用）';
COMMENT ON COLUMN room_participants.fuzzy_privacy IS '是否开启模糊隐私出发点模式';
COMMENT ON COLUMN room_participants.updated_at IS '成员信息最近更新时间';

-- 索引用途：按房间短码快速拉取全部成员列表
CREATE INDEX IF NOT EXISTS idx_room_participants_room_code ON room_participants (room_code);
COMMENT ON INDEX idx_room_participants_room_code IS '按房间短码查询全部参与成员出发地';

CREATE TABLE IF NOT EXISTS room_votes (
  room_code VARCHAR(12) NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  voter_id VARCHAR(128) NOT NULL,
  station_id VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_code, voter_id, station_id)
);

COMMENT ON TABLE room_votes IS '房间候选商圈成员投票记录表';
COMMENT ON COLUMN room_votes.room_code IS '所属房间短码';
COMMENT ON COLUMN room_votes.voter_id IS '投票人标识（微信 OpenID 或成员ID）';
COMMENT ON COLUMN room_votes.station_id IS '所投候选商圈对应的站点ID';
COMMENT ON COLUMN room_votes.created_at IS '投票提交时间';

-- 索引用途：按房间与站点聚合统计票数
CREATE INDEX IF NOT EXISTS idx_room_votes_room_station ON room_votes (room_code, station_id);
COMMENT ON INDEX idx_room_votes_room_station IS '按房间与候选站点聚合统计投票数';

CREATE TABLE IF NOT EXISTS route_eta_cache (
  cache_key VARCHAR(128) PRIMARY KEY,
  city_id VARCHAR(24) NOT NULL,
  origin_key VARCHAR(64) NOT NULL,
  dest_station_id VARCHAR(64) NOT NULL,
  travel_mode VARCHAR(16) NOT NULL,
  time_bucket VARCHAR(16) NOT NULL,
  eta_minutes INTEGER NOT NULL,
  source VARCHAR(24) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

COMMENT ON TABLE route_eta_cache IS '外部地图精准门到门耗时分层缓存表（用于降低第三方API成本）';
COMMENT ON COLUMN route_eta_cache.cache_key IS '缓存组合键（city:origin:dest:mode:bucket）';
COMMENT ON COLUMN route_eta_cache.city_id IS '城市标识';
COMMENT ON COLUMN route_eta_cache.origin_key IS '起点网格或站点编码';
COMMENT ON COLUMN route_eta_cache.dest_station_id IS '目标候选商圈站点ID';
COMMENT ON COLUMN route_eta_cache.travel_mode IS '出行方式';
COMMENT ON COLUMN route_eta_cache.time_bucket IS '时段桶（weekday_peak / off_peak / weekend）';
COMMENT ON COLUMN route_eta_cache.eta_minutes IS '缓存的门到门预计耗时（分钟）';
COMMENT ON COLUMN route_eta_cache.source IS '数据来源（tencent_map / local_graph）';
COMMENT ON COLUMN route_eta_cache.expires_at IS '缓存过期时间';

-- 索引用途：按过期时间清理失效路径耗时缓存
CREATE INDEX IF NOT EXISTS idx_route_eta_cache_expires_at ON route_eta_cache (expires_at);
COMMENT ON INDEX idx_route_eta_cache_expires_at IS '清理已过期的外部地图门到门耗时缓存';
