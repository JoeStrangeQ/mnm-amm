import type { Idl } from "@coral-xyz/anchor";

export const MNM_IDL: Idl = {
  "address": "MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5",
  "metadata": {
    "name": "mnm_amm",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "MnM: Dynamic Bin Shifting AMM on Solana"
  },
  "instructions": [
    {
      "name": "add_liquidity",
      "docs": [
        "Add concentrated liquidity to specified bins."
      ],
      "discriminator": [
        181,
        157,
        89,
        67,
        143,
        182,
        52,
        72
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "tick_map",
            "position"
          ]
        },
        {
          "name": "tick_map",
          "writable": true
        },
        {
          "name": "bin_array",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "token_mint_x"
        },
        {
          "name": "token_mint_y"
        },
        {
          "name": "token_vault_x",
          "writable": true
        },
        {
          "name": "token_vault_y",
          "writable": true
        },
        {
          "name": "user_token_x",
          "writable": true
        },
        {
          "name": "user_token_y",
          "writable": true
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X"
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y"
          ]
        }
      ],
      "args": [
        {
          "name": "liquidity_params",
          "type": {
            "vec": {
              "defined": {
                "name": "LiquidityParam"
              }
            }
          }
        }
      ]
    },
    {
      "name": "claim_fees",
      "docs": [
        "Claim accumulated trading fees from a position."
      ],
      "discriminator": [
        82,
        251,
        233,
        156,
        12,
        52,
        184,
        202
      ],
      "accounts": [
        {
          "name": "pool",
          "relations": [
            "position",
            "bin_array"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "bin_array"
        },
        {
          "name": "token_mint_x"
        },
        {
          "name": "token_mint_y"
        },
        {
          "name": "token_vault_x",
          "writable": true
        },
        {
          "name": "token_vault_y",
          "writable": true
        },
        {
          "name": "user_token_x",
          "writable": true
        },
        {
          "name": "user_token_y",
          "writable": true
        },
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X"
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "claim_protocol_fees",
      "docs": [
        "Claim accumulated protocol fees (authority only)."
      ],
      "discriminator": [
        34,
        142,
        219,
        112,
        109,
        54,
        133,
        23
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "token_mint_x"
        },
        {
          "name": "token_mint_y"
        },
        {
          "name": "token_vault_x",
          "writable": true
        },
        {
          "name": "token_vault_y",
          "writable": true
        },
        {
          "name": "recipient_x",
          "writable": true
        },
        {
          "name": "recipient_y",
          "writable": true
        },
        {
          "name": "authority",
          "signer": true
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X"
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "close_position",
      "docs": [
        "Close an empty position and reclaim rent (LP only)."
      ],
      "discriminator": [
        123,
        134,
        81,
        0,
        49,
        68,
        98,
        98
      ],
      "accounts": [
        {
          "name": "pool",
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "position"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "configure_shift",
      "docs": [
        "Configure bin shifting parameters for a pool (authority only)."
      ],
      "discriminator": [
        75,
        144,
        60,
        195,
        128,
        8,
        153,
        6
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "authority",
          "signer": true
        }
      ],
      "args": [
        {
          "name": "shift_enabled",
          "type": "u8"
        },
        {
          "name": "shift_default_mode",
          "type": "u8"
        },
        {
          "name": "max_shift_bins",
          "type": "u8"
        },
        {
          "name": "shift_cooldown_slots",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initialize_bin_array",
      "docs": [
        "Initialize a bin array for a pool (called before add_liquidity)."
      ],
      "discriminator": [
        35,
        86,
        19,
        185,
        78,
        212,
        75,
        211
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "bin_array",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  105,
                  110,
                  95,
                  97,
                  114,
                  114,
                  97,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "arg",
                "path": "index"
              }
            ]
          }
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "index",
          "type": "i32"
        }
      ]
    },
    {
      "name": "initialize_pool",
      "docs": [
        "Initialize a new liquidity pool with the specified parameters."
      ],
      "discriminator": [
        95,
        180,
        10,
        172,
        84,
        174,
        232,
        40
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "token_mint_x"
              },
              {
                "kind": "account",
                "path": "token_mint_y"
              },
              {
                "kind": "arg",
                "path": "bin_step"
              }
            ]
          }
        },
        {
          "name": "token_mint_x"
        },
        {
          "name": "token_mint_y"
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)"
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)"
          ]
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "bin_step",
          "type": "u16"
        },
        {
          "name": "active_bin_id",
          "type": "i32"
        },
        {
          "name": "protocol_fee_bps",
          "type": "u16"
        },
        {
          "name": "lp_fee_bps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "initialize_position",
      "docs": [
        "Initialize a position for an LP (called before add_liquidity)."
      ],
      "discriminator": [
        219,
        192,
        234,
        71,
        190,
        191,
        102,
        80
      ],
      "accounts": [
        {
          "name": "pool"
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "lower_bin_id"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "lower_bin_id",
          "type": "i32"
        }
      ]
    },
    {
      "name": "initialize_tick_map",
      "docs": [
        "Initialize the tick map for a pool (called after initialize_pool)."
      ],
      "discriminator": [
        222,
        31,
        89,
        126,
        119,
        199,
        229,
        183
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "tick_map",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  105,
                  99,
                  107,
                  95,
                  109,
                  97,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initialize_vaults",
      "docs": [
        "Initialize token vaults for a pool (called after initialize_pool)."
      ],
      "discriminator": [
        234,
        84,
        214,
        3,
        128,
        195,
        81,
        125
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "token_mint_x"
        },
        {
          "name": "token_mint_y"
        },
        {
          "name": "token_vault_x",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  120
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "token_vault_y",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pool"
              }
            ]
          }
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)"
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)"
          ]
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "move_liquidity",
      "docs": [
        "Move liquidity between bins (the dynamic shifting engine)."
      ],
      "discriminator": [
        20,
        32,
        95,
        239,
        213,
        242,
        237,
        45
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "tick_map",
            "position"
          ]
        },
        {
          "name": "tick_map",
          "writable": true
        },
        {
          "name": "bin_array",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        }
      ],
      "args": [
        {
          "name": "source_bins",
          "type": {
            "vec": "i32"
          }
        },
        {
          "name": "dest_bins",
          "type": {
            "vec": "i32"
          }
        },
        {
          "name": "amounts",
          "type": {
            "vec": "u64"
          }
        }
      ]
    },
    {
      "name": "pause_pool",
      "docs": [
        "Pause the pool (authority only)."
      ],
      "discriminator": [
        160,
        15,
        12,
        189,
        160,
        0,
        243,
        245
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "authority",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "remove_liquidity",
      "docs": [
        "Remove liquidity from a position."
      ],
      "discriminator": [
        80,
        85,
        209,
        72,
        24,
        206,
        177,
        108
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "tick_map",
            "position"
          ]
        },
        {
          "name": "tick_map",
          "writable": true
        },
        {
          "name": "bin_array",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "token_mint_x"
        },
        {
          "name": "token_mint_y"
        },
        {
          "name": "token_vault_x",
          "writable": true
        },
        {
          "name": "token_vault_y",
          "writable": true
        },
        {
          "name": "user_token_x",
          "writable": true
        },
        {
          "name": "user_token_y",
          "writable": true
        },
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X"
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y"
          ]
        }
      ],
      "args": [
        {
          "name": "bin_ids",
          "type": {
            "vec": "i32"
          }
        },
        {
          "name": "amounts",
          "type": {
            "vec": "u64"
          }
        }
      ]
    },
    {
      "name": "set_shift_mode",
      "docs": [
        "Set or change the shift mode for a position (0=static, 1=right, 2=left, 3=both)."
      ],
      "discriminator": [
        32,
        183,
        243,
        9,
        8,
        178,
        50,
        43
      ],
      "accounts": [
        {
          "name": "pool",
          "relations": [
            "position",
            "bin_array"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "bin_array",
          "writable": true
        },
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        }
      ],
      "args": [
        {
          "name": "mode",
          "type": "u8"
        }
      ]
    },
    {
      "name": "swap",
      "docs": [
        "Execute a swap through the pool's bins."
      ],
      "discriminator": [
        248,
        198,
        158,
        145,
        225,
        117,
        135,
        200
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "relations": [
            "tick_map"
          ]
        },
        {
          "name": "tick_map",
          "writable": true
        },
        {
          "name": "bin_array",
          "writable": true
        },
        {
          "name": "token_mint_x"
        },
        {
          "name": "token_mint_y"
        },
        {
          "name": "token_vault_x",
          "writable": true
        },
        {
          "name": "token_vault_y",
          "writable": true
        },
        {
          "name": "user_token_in",
          "writable": true
        },
        {
          "name": "user_token_out",
          "writable": true
        },
        {
          "name": "user",
          "signer": true
        },
        {
          "name": "token_program_in",
          "docs": [
            "Token program for the input token"
          ]
        },
        {
          "name": "token_program_out",
          "docs": [
            "Token program for the output token"
          ]
        }
      ],
      "args": [
        {
          "name": "amount_in",
          "type": "u64"
        },
        {
          "name": "min_amount_out",
          "type": "u64"
        },
        {
          "name": "swap_x_to_y",
          "type": "bool"
        }
      ]
    },
    {
      "name": "unpause_pool",
      "docs": [
        "Unpause the pool (authority only)."
      ],
      "discriminator": [
        241,
        148,
        129,
        243,
        222,
        125,
        125,
        160
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true
        },
        {
          "name": "authority",
          "signer": true
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "BinArray",
      "discriminator": [
        92,
        142,
        92,
        220,
        5,
        148,
        70,
        181
      ]
    },
    {
      "name": "PoolState",
      "discriminator": [
        247,
        237,
        227,
        245,
        215,
        195,
        222,
        70
      ]
    },
    {
      "name": "Position",
      "discriminator": [
        170,
        188,
        143,
        228,
        122,
        64,
        247,
        208
      ]
    },
    {
      "name": "TickMap",
      "discriminator": [
        54,
        172,
        252,
        132,
        190,
        134,
        117,
        162
      ]
    }
  ],
  "events": [
    {
      "name": "FeesClaimed",
      "discriminator": [
        22,
        104,
        110,
        222,
        38,
        157,
        14,
        62
      ]
    },
    {
      "name": "LiquidityAdded",
      "discriminator": [
        154,
        26,
        221,
        108,
        238,
        64,
        217,
        161
      ]
    },
    {
      "name": "LiquidityMoved",
      "discriminator": [
        163,
        130,
        208,
        150,
        182,
        203,
        15,
        247
      ]
    },
    {
      "name": "LiquidityRemoved",
      "discriminator": [
        225,
        105,
        216,
        39,
        124,
        116,
        169,
        189
      ]
    },
    {
      "name": "PoolCreated",
      "discriminator": [
        202,
        44,
        41,
        88,
        104,
        220,
        157,
        82
      ]
    },
    {
      "name": "PoolPausedEvent",
      "discriminator": [
        64,
        89,
        81,
        0,
        157,
        164,
        150,
        122
      ]
    },
    {
      "name": "PositionClosed",
      "discriminator": [
        157,
        163,
        227,
        228,
        13,
        97,
        138,
        121
      ]
    },
    {
      "name": "ProtocolFeesClaimed",
      "discriminator": [
        22,
        228,
        205,
        252,
        57,
        17,
        156,
        252
      ]
    },
    {
      "name": "ShiftConfigured",
      "discriminator": [
        167,
        216,
        168,
        16,
        240,
        194,
        213,
        123
      ]
    },
    {
      "name": "ShiftModeChanged",
      "discriminator": [
        204,
        204,
        110,
        182,
        220,
        174,
        132,
        101
      ]
    },
    {
      "name": "SwapExecuted",
      "discriminator": [
        150,
        166,
        26,
        225,
        28,
        89,
        38,
        79
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "InvalidBinStep",
      "msg": "Bin step must be between 1 and 500"
    },
    {
      "code": 6001,
      "name": "ExcessiveFee",
      "msg": "Fee exceeds maximum allowed (1000 bps = 10%)"
    },
    {
      "code": 6002,
      "name": "SlippageExceeded",
      "msg": "Slippage tolerance exceeded"
    },
    {
      "code": 6003,
      "name": "InsufficientLiquidity",
      "msg": "Insufficient liquidity in bin"
    },
    {
      "code": 6004,
      "name": "BinIndexOutOfRange",
      "msg": "Bin index out of range"
    },
    {
      "code": 6005,
      "name": "EmptyPosition",
      "msg": "Position has no liquidity in specified bin"
    },
    {
      "code": 6006,
      "name": "MaxBinsExceeded",
      "msg": "Maximum bins per position exceeded"
    },
    {
      "code": 6007,
      "name": "PoolPaused",
      "msg": "Pool is paused"
    },
    {
      "code": 6008,
      "name": "InvalidBinArrayIndex",
      "msg": "Invalid bin array index"
    },
    {
      "code": 6009,
      "name": "MathOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6010,
      "name": "SwapAmountTooSmall",
      "msg": "Swap amount too small"
    },
    {
      "code": 6011,
      "name": "MaxCrossingsExceeded",
      "msg": "Maximum bin crossings exceeded"
    },
    {
      "code": 6012,
      "name": "MismatchedBinCounts",
      "msg": "Source and destination bin counts must match"
    },
    {
      "code": 6013,
      "name": "Unauthorized",
      "msg": "Unauthorized"
    },
    {
      "code": 6014,
      "name": "InvalidTokenPair",
      "msg": "Invalid token pair"
    },
    {
      "code": 6015,
      "name": "InvalidTokenProgram",
      "msg": "Invalid token program"
    },
    {
      "code": 6016,
      "name": "ActiveBinIdOutOfRange",
      "msg": "Active bin ID out of range"
    },
    {
      "code": 6017,
      "name": "PositionNotEmpty",
      "msg": "Position still has liquidity or unclaimed fees"
    },
    {
      "code": 6018,
      "name": "InvalidShiftMode",
      "msg": "Invalid shift mode (must be 0-3)"
    },
    {
      "code": 6019,
      "name": "ShiftNotEnabled",
      "msg": "Bin shifting is not enabled on this pool"
    },
    {
      "code": 6020,
      "name": "InvalidBinArray",
      "msg": "Bin array does not cover this position's range"
    },
    {
      "code": 6021,
      "name": "ShiftCooldownActive",
      "msg": "Shift cooldown is active, try again later"
    }
  ],
  "types": [
    {
      "name": "Bin",
      "docs": [
        "A single bin storing liquidity and fee accumulators.",
        "Each bin represents a discrete price point in the AMM."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "liquidity_x",
            "docs": [
              "Token X liquidity deposited in this bin"
            ],
            "type": "u64"
          },
          {
            "name": "liquidity_y",
            "docs": [
              "Token Y liquidity deposited in this bin"
            ],
            "type": "u64"
          },
          {
            "name": "fee_growth_x",
            "docs": [
              "Fee growth per unit liquidity for token X (Q64.64 fixed-point)"
            ],
            "type": "u128"
          },
          {
            "name": "fee_growth_y",
            "docs": [
              "Fee growth per unit liquidity for token Y (Q64.64 fixed-point)"
            ],
            "type": "u128"
          },
          {
            "name": "shift_liquidity_x",
            "docs": [
              "Token X liquidity that shifts with price (subset of liquidity_x)"
            ],
            "type": "u64"
          },
          {
            "name": "shift_liquidity_y",
            "docs": [
              "Token Y liquidity that shifts with price (subset of liquidity_y)"
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "BinArray",
      "docs": [
        "BinArray stores a contiguous range of 64 bins.",
        "",
        "PDA seeds: [b\"bin_array\", pool.key(), &index.to_le_bytes()]",
        "",
        "A bin at global `bin_id` maps to:",
        "array_index = bin_id.div_euclid(BINS_PER_ARRAY as i32)",
        "inner_index = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize"
      ],
      "serialization": "bytemuckunsafe",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool this bin array belongs to"
            ],
            "type": "pubkey"
          },
          {
            "name": "index",
            "docs": [
              "Array index (bin_id.div_euclid(64))"
            ],
            "type": "i32"
          },
          {
            "name": "bump",
            "docs": [
              "PDA bump seed"
            ],
            "type": "u8"
          },
          {
            "name": "_padding",
            "docs": [
              "Alignment padding to 8-byte boundary"
            ],
            "type": {
              "array": [
                "u8",
                3
              ]
            }
          },
          {
            "name": "bins",
            "docs": [
              "The 64 bins in this array (4096 bytes)"
            ],
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "Bin"
                  }
                },
                64
              ]
            }
          },
          {
            "name": "active_bins",
            "docs": [
              "Bitmap of active bins in this array (1 bit per bin, bit i = bins[i]).",
              "Fixes H-03: replaces TickMap's aliased rem_euclid(896) with 1:1 mapping."
            ],
            "type": "u64"
          },
          {
            "name": "_reserved",
            "docs": [
              "Reserved for future use"
            ],
            "type": {
              "array": [
                "u8",
                56
              ]
            }
          }
        ]
      }
    },
    {
      "name": "FeesClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "fees_x",
            "type": "u64"
          },
          {
            "name": "fees_y",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "LiquidityAdded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "total_x",
            "type": "u64"
          },
          {
            "name": "total_y",
            "type": "u64"
          },
          {
            "name": "bin_count",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "LiquidityMoved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "move_count",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "LiquidityParam",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bin_id",
            "type": "i32"
          },
          {
            "name": "amount_x",
            "type": "u64"
          },
          {
            "name": "amount_y",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "LiquidityRemoved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "total_x",
            "type": "u64"
          },
          {
            "name": "total_y",
            "type": "u64"
          },
          {
            "name": "bin_count",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "PoolCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "token_mint_x",
            "type": "pubkey"
          },
          {
            "name": "token_mint_y",
            "type": "pubkey"
          },
          {
            "name": "bin_step",
            "type": "u16"
          },
          {
            "name": "active_bin_id",
            "type": "i32"
          }
        ]
      }
    },
    {
      "name": "PoolPausedEvent",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "paused",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "PoolState",
      "serialization": "bytemuckunsafe",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "docs": [
              "Pool creator/admin"
            ],
            "type": "pubkey"
          },
          {
            "name": "token_mint_x",
            "docs": [
              "Token X mint"
            ],
            "type": "pubkey"
          },
          {
            "name": "token_mint_y",
            "docs": [
              "Token Y mint"
            ],
            "type": "pubkey"
          },
          {
            "name": "token_vault_x",
            "docs": [
              "Token X vault"
            ],
            "type": "pubkey"
          },
          {
            "name": "token_vault_y",
            "docs": [
              "Token Y vault"
            ],
            "type": "pubkey"
          },
          {
            "name": "active_bin_id",
            "docs": [
              "Current active bin (determines price)"
            ],
            "type": "i32"
          },
          {
            "name": "bin_step",
            "docs": [
              "Basis points between bin prices (e.g. 10 = 0.10%)"
            ],
            "type": "u16"
          },
          {
            "name": "protocol_fee_bps",
            "docs": [
              "Protocol fee in basis points"
            ],
            "type": "u16"
          },
          {
            "name": "lp_fee_bps",
            "docs": [
              "LP fee in basis points"
            ],
            "type": "u16"
          },
          {
            "name": "_padding1",
            "docs": [
              "Alignment padding (i32 + 3*u16 = 10 bytes, need 6 to reach 8-byte boundary)"
            ],
            "type": {
              "array": [
                "u8",
                6
              ]
            }
          },
          {
            "name": "total_liquidity_x",
            "docs": [
              "Total X liquidity across all bins"
            ],
            "type": "u64"
          },
          {
            "name": "total_liquidity_y",
            "docs": [
              "Total Y liquidity across all bins"
            ],
            "type": "u64"
          },
          {
            "name": "fee_growth_global_x",
            "docs": [
              "Global fee accumulator for token X (Q64.64 fixed-point per unit liquidity)"
            ],
            "type": "u128"
          },
          {
            "name": "fee_growth_global_y",
            "docs": [
              "Global fee accumulator for token Y (Q64.64 fixed-point per unit liquidity)"
            ],
            "type": "u128"
          },
          {
            "name": "protocol_fees_x",
            "docs": [
              "Accumulated protocol fees for token X"
            ],
            "type": "u64"
          },
          {
            "name": "protocol_fees_y",
            "docs": [
              "Accumulated protocol fees for token Y"
            ],
            "type": "u64"
          },
          {
            "name": "is_paused",
            "docs": [
              "Emergency pause flag (0 = active, 1 = paused)"
            ],
            "type": "u8"
          },
          {
            "name": "bump",
            "docs": [
              "PDA bump seed"
            ],
            "type": "u8"
          },
          {
            "name": "_padding2",
            "docs": [
              "Alignment padding to 8-byte boundary"
            ],
            "type": {
              "array": [
                "u8",
                6
              ]
            }
          },
          {
            "name": "shift_enabled",
            "docs": [
              "Whether on-chain bin shifting is enabled for this pool (0=disabled, 1=enabled)"
            ],
            "type": "u8"
          },
          {
            "name": "shift_default_mode",
            "docs": [
              "Default shift mode for new positions (0=static, 1=right, 2=left, 3=both)"
            ],
            "type": "u8"
          },
          {
            "name": "max_shift_bins",
            "docs": [
              "Maximum number of bins shifted per bin crossing during swap (default: 4)"
            ],
            "type": "u8"
          },
          {
            "name": "_shift_padding",
            "docs": [
              "Padding for shift config alignment"
            ],
            "type": {
              "array": [
                "u8",
                5
              ]
            }
          },
          {
            "name": "shift_cooldown_slots",
            "docs": [
              "Minimum slots between shift operations (0=no cooldown)"
            ],
            "type": "u64"
          },
          {
            "name": "last_shift_slot",
            "docs": [
              "Slot of the last shift operation (0=never shifted)"
            ],
            "type": "u64"
          },
          {
            "name": "token_program_x",
            "docs": [
              "Token program for mint X (Token or Token-2022)"
            ],
            "type": "pubkey"
          },
          {
            "name": "token_program_y",
            "docs": [
              "Token program for mint Y (Token or Token-2022)"
            ],
            "type": "pubkey"
          },
          {
            "name": "_reserved",
            "docs": [
              "Reserved for future use"
            ],
            "type": {
              "array": [
                "u8",
                40
              ]
            }
          }
        ]
      }
    },
    {
      "name": "Position",
      "docs": [
        "Position represents an LP's liquidity across a contiguous range of bins.",
        "",
        "PDA seeds: [b\"position\", pool.key(), owner.key(), &lower_bin_id.to_le_bytes()]"
      ],
      "serialization": "bytemuckunsafe",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "docs": [
              "Position owner's public key"
            ],
            "type": "pubkey"
          },
          {
            "name": "pool",
            "docs": [
              "Pool this position belongs to"
            ],
            "type": "pubkey"
          },
          {
            "name": "lower_bin_id",
            "docs": [
              "Lower bound bin ID (inclusive)"
            ],
            "type": "i32"
          },
          {
            "name": "upper_bin_id",
            "docs": [
              "Upper bound bin ID (inclusive)"
            ],
            "type": "i32"
          },
          {
            "name": "liquidity_x",
            "docs": [
              "Token X liquidity deposited per bin (index 0 = lower_bin_id, etc.)"
            ],
            "type": {
              "array": [
                "u64",
                64
              ]
            }
          },
          {
            "name": "liquidity_y",
            "docs": [
              "Token Y liquidity deposited per bin (index 0 = lower_bin_id, etc.)"
            ],
            "type": {
              "array": [
                "u64",
                64
              ]
            }
          },
          {
            "name": "fee_checkpoint_x",
            "docs": [
              "Per-bin fee growth X checkpoints (Q64.64). Fixes H-05: replaces global checkpoint."
            ],
            "type": {
              "array": [
                "u128",
                64
              ]
            }
          },
          {
            "name": "fee_checkpoint_y",
            "docs": [
              "Per-bin fee growth Y checkpoints (Q64.64). Fixes H-05: replaces global checkpoint."
            ],
            "type": {
              "array": [
                "u128",
                64
              ]
            }
          },
          {
            "name": "fees_owed_x",
            "docs": [
              "Unclaimed fees owed in token X"
            ],
            "type": "u64"
          },
          {
            "name": "fees_owed_y",
            "docs": [
              "Unclaimed fees owed in token Y"
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "docs": [
              "PDA bump seed"
            ],
            "type": "u8"
          },
          {
            "name": "shift_mode",
            "docs": [
              "Shift mode: 0=static (no shift), 1=right, 2=left, 3=both"
            ],
            "type": "u8"
          },
          {
            "name": "_padding",
            "docs": [
              "Alignment padding to 8-byte boundary"
            ],
            "type": {
              "array": [
                "u8",
                6
              ]
            }
          }
        ]
      }
    },
    {
      "name": "PositionClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "ProtocolFeesClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "fees_x",
            "type": "u64"
          },
          {
            "name": "fees_y",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ShiftConfigured",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "shift_enabled",
            "type": "u8"
          },
          {
            "name": "shift_default_mode",
            "type": "u8"
          },
          {
            "name": "max_shift_bins",
            "type": "u8"
          },
          {
            "name": "shift_cooldown_slots",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ShiftModeChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "old_mode",
            "type": "u8"
          },
          {
            "name": "new_mode",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "SwapExecuted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "amount_in",
            "type": "u64"
          },
          {
            "name": "amount_out",
            "type": "u64"
          },
          {
            "name": "fee",
            "type": "u64"
          },
          {
            "name": "swap_x_to_y",
            "type": "bool"
          },
          {
            "name": "active_bin_id",
            "type": "i32"
          }
        ]
      }
    },
    {
      "name": "TickMap",
      "docs": [
        "TickMap provides O(1) lookup of active bins using a bitmap.",
        "",
        "Each bit represents one bin. Use leading_zeros/trailing_zeros for",
        "efficient next-active-bin traversal during swaps.",
        "",
        "PDA seeds: [b\"tick_map\", pool.key()]"
      ],
      "serialization": "bytemuckunsafe",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool this tick map belongs to"
            ],
            "type": "pubkey"
          },
          {
            "name": "bitmap",
            "docs": [
              "Bitmap for active bin tracking (896 bits)"
            ],
            "type": {
              "array": [
                "u64",
                14
              ]
            }
          },
          {
            "name": "bump",
            "docs": [
              "PDA bump seed"
            ],
            "type": "u8"
          },
          {
            "name": "_padding",
            "docs": [
              "Alignment padding to 8-byte boundary"
            ],
            "type": {
              "array": [
                "u8",
                7
              ]
            }
          },
          {
            "name": "_reserved",
            "docs": [
              "Reserved for future use"
            ],
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          }
        ]
      }
    }
  ]
} as unknown as Idl;
