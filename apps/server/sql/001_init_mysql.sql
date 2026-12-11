-- Lets Meet 核心业务表初始化脚本（MySQL 8.0 / 微信云托管兼容）

CREATE TABLE IF NOT EXISTS rooms (
  code VARCHAR(12) NOT NULL COMMENT '6位大写房间短码主键（用于微信群卡片分享）',
  title VARCHAR(64) NOT NULL COMMENT '聚会房间标题',
  city_id VARCHAR(24) NOT NULL COMMENT '城市标识（beijing / shanghai）',
  strategy VARCHAR(24) NOT NULL DEFAULT 'fair' COMMENT '公平计算策略（fair / min_total / care_someone）',
  care_participant_id VARCHAR(64) NULL COMMENT '照顾某人策略下被重点照顾的成员ID',
  scope VARCHAR(24) NOT NULL DEFAULT 'hotspots' COMMENT '候选点范围（hotspots / all_stations）',
  creator_open_id VARCHAR(128) NOT NULL COMMENT '房间发起人的微信 OpenID',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '房间创建时间（UTC）',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '房间最近更新时间（UTC）',
  expires_at DATETIME(3) NOT NULL COMMENT '房间自动过期清理时间（UTC）',
  PRIMARY KEY (code),
  INDEX idx_rooms_expires_at (expires_at) COMMENT '用于定期扫描并清理已过期聚会房间'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='多人约局公平中间点房间主表';

CREATE TABLE IF NOT EXISTS room_participants (
  id VARCHAR(64) NOT NULL COMMENT '成员记录唯一ID',
  room_code VARCHAR(12) NOT NULL COMMENT '所属房间短码外键',
  user_open_id VARCHAR(128) NULL COMMENT '微信用户 OpenID（用于识别本人修改）',
  nickname VARCHAR(32) NOT NULL COMMENT '成员展示昵称',
  avatar_color VARCHAR(32) NULL COMMENT '成员地图标记头像颜色HEX',
  origin_type VARCHAR(16) NOT NULL COMMENT '出发点类型（station 地铁站 / point 任意坐标）',
  station_id VARCHAR(64) NULL COMMENT '关联地铁站点ID（origin_type 为 station 时有效）',
  origin_name VARCHAR(64) NOT NULL COMMENT '出发地展示名称（可为模糊商圈或地铁站名）',
  lat DOUBLE NOT NULL COMMENT '出发地 GCJ-02 纬度',
  lng DOUBLE NOT NULL COMMENT '出发地 GCJ-02 经度',
  travel_mode VARCHAR(16) NOT NULL DEFAULT 'transit' COMMENT '出行方式（transit / taxi / cycling）',
  weight DOUBLE NULL COMMENT '成员耗时权重（照顾某人策略使用）',
  fuzzy_privacy TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否开启模糊隐私出发点模式（1开启 / 0关闭）',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '成员信息最近更新时间（UTC）',
  PRIMARY KEY (id),
  INDEX idx_room_participants_room_code (room_code) COMMENT '按房间短码查询全部参与成员出发地',
  CONSTRAINT fk_room_participants_room_code
    FOREIGN KEY (room_code) REFERENCES rooms (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='聚会房间成员出发地配置表';

CREATE TABLE IF NOT EXISTS room_votes (
  room_code VARCHAR(12) NOT NULL COMMENT '所属房间短码',
  voter_id VARCHAR(128) NOT NULL COMMENT '投票人标识（微信 OpenID 或成员ID）',
  station_id VARCHAR(64) NOT NULL COMMENT '所投候选商圈对应的站点ID',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '投票提交时间（UTC）',
  PRIMARY KEY (room_code, voter_id, station_id),
  INDEX idx_room_votes_room_station (room_code, station_id) COMMENT '按房间与候选站点聚合统计投票数',
  CONSTRAINT fk_room_votes_room_code
    FOREIGN KEY (room_code) REFERENCES rooms (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='房间候选商圈成员投票记录表';

CREATE TABLE IF NOT EXISTS route_eta_cache (
  cache_key VARCHAR(128) NOT NULL COMMENT '缓存组合键（city:origin:dest:mode:bucket）',
  city_id VARCHAR(24) NOT NULL COMMENT '城市标识',
  origin_key VARCHAR(64) NOT NULL COMMENT '起点网格或站点编码',
  dest_station_id VARCHAR(64) NOT NULL COMMENT '目标候选商圈站点ID',
  travel_mode VARCHAR(16) NOT NULL COMMENT '出行方式',
  time_bucket VARCHAR(16) NOT NULL COMMENT '时段桶（weekday_peak / off_peak / weekend）',
  eta_minutes INT NOT NULL COMMENT '缓存的门到门预计耗时（分钟）',
  source VARCHAR(24) NOT NULL COMMENT '数据来源（tencent_map / local_graph）',
  expires_at DATETIME(3) NOT NULL COMMENT '缓存过期时间（UTC）',
  PRIMARY KEY (cache_key),
  INDEX idx_route_eta_cache_expires_at (expires_at) COMMENT '清理已过期的外部地图门到门耗时缓存'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='外部地图精准门到门耗时分层缓存表（用于降低第三方API成本）';
