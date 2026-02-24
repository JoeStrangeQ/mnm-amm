import type { Idl } from "@coral-xyz/anchor";

export const MNM_IDL: Idl = {
  "address": "MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5",
  "metadata": {
    "name": "mnm_amm",
    "version": "1.0.0",
    "spec": "0.1.0",
    "description": "MnM AMM — Dynamic Bin Shifting Concentrated Liquidity Market Maker on Solana"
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
          "docs": [
            "The liquidity pool to deposit into."
          ],
          "writable": true,
          "relations": [
            "tick_map",
            "position"
          ]
        },
        {
          "name": "tick_map",
          "docs": [
            "The tick map tracking active bins for this pool."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array containing the target bins for deposit."
          ],
          "writable": true
        },
        {
          "name": "position",
          "docs": [
            "The LP's position account to credit liquidity to."
          ],
          "writable": true
        },
        {
          "name": "token_mint_x",
          "docs": [
            "Mint of token X."
          ]
        },
        {
          "name": "token_mint_y",
          "docs": [
            "Mint of token Y."
          ]
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Pool's token X vault PDA receiving deposited tokens."
          ],
          "writable": true
        },
        {
          "name": "token_vault_y",
          "docs": [
            "Pool's token Y vault PDA receiving deposited tokens."
          ],
          "writable": true
        },
        {
          "name": "user_token_x",
          "docs": [
            "User's token X account to transfer from."
          ],
          "writable": true
        },
        {
          "name": "user_token_y",
          "docs": [
            "User's token Y account to transfer from."
          ],
          "writable": true
        },
        {
          "name": "owner",
          "docs": [
            "The LP owner signing the transaction."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)."
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)."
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
          "docs": [
            "The pool this position belongs to."
          ],
          "relations": [
            "position",
            "bin_array"
          ]
        },
        {
          "name": "position",
          "docs": [
            "The LP's position with accumulated fees to claim."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array containing this position's bins (for fee growth lookup)."
          ]
        },
        {
          "name": "token_mint_x",
          "docs": [
            "Mint of token X."
          ]
        },
        {
          "name": "token_mint_y",
          "docs": [
            "Mint of token Y."
          ]
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Pool's token X vault PDA to transfer fees from."
          ],
          "writable": true
        },
        {
          "name": "token_vault_y",
          "docs": [
            "Pool's token Y vault PDA to transfer fees from."
          ],
          "writable": true
        },
        {
          "name": "user_token_x",
          "docs": [
            "User's token X account to receive claimed fees."
          ],
          "writable": true
        },
        {
          "name": "user_token_y",
          "docs": [
            "User's token Y account to receive claimed fees."
          ],
          "writable": true
        },
        {
          "name": "owner",
          "docs": [
            "The position owner claiming the fees."
          ],
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)."
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)."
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
          "docs": [
            "The pool from which to claim protocol fees."
          ],
          "writable": true
        },
        {
          "name": "token_mint_x",
          "docs": [
            "Mint of token X."
          ]
        },
        {
          "name": "token_mint_y",
          "docs": [
            "Mint of token Y."
          ]
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Pool's token X vault PDA holding the fees."
          ],
          "writable": true
        },
        {
          "name": "token_vault_y",
          "docs": [
            "Pool's token Y vault PDA holding the fees."
          ],
          "writable": true
        },
        {
          "name": "recipient_x",
          "docs": [
            "Authority's token X account to receive claimed fees."
          ],
          "writable": true
        },
        {
          "name": "recipient_y",
          "docs": [
            "Authority's token Y account to receive claimed fees."
          ],
          "writable": true
        },
        {
          "name": "authority",
          "docs": [
            "The pool authority claiming the fees."
          ],
          "signer": true
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)."
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)."
          ]
        }
      ],
      "args": []
    },
    {
      "name": "close_bin_array",
      "docs": [
        "Close an empty bin array and reclaim rent (pool authority or deploy authority)."
      ],
      "discriminator": [
        68,
        174,
        88,
        80,
        181,
        204,
        19,
        224
      ],
      "accounts": [
        {
          "name": "bin_array",
          "docs": [
            "The bin array to close."
          ],
          "writable": true
        },
        {
          "name": "pool",
          "docs": [
            "The pool this bin array belongs to."
          ]
        },
        {
          "name": "authority",
          "docs": [
            "Authority receiving rent — must be pool authority or deploy authority."
          ],
          "writable": true,
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "close_pool",
      "docs": [
        "Close an empty pool and reclaim rent (authority only)."
      ],
      "discriminator": [
        140,
        189,
        209,
        23,
        239,
        62,
        239,
        11
      ],
      "accounts": [
        {
          "name": "pool",
          "docs": [
            "The pool to close. Must have zero liquidity and zero protocol fees."
          ],
          "writable": true
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Pool's token X vault (must be empty)."
          ]
        },
        {
          "name": "token_vault_y",
          "docs": [
            "Pool's token Y vault (must be empty)."
          ]
        },
        {
          "name": "authority",
          "docs": [
            "The pool authority who receives reclaimed rent."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "pool"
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
          "docs": [
            "The pool this position belongs to."
          ],
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "docs": [
            "The position to close. Must have zero liquidity and zero unclaimed fees."
          ],
          "writable": true
        },
        {
          "name": "owner",
          "docs": [
            "The position owner who receives reclaimed rent."
          ],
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
      "name": "close_tick_map",
      "docs": [
        "Close a tick map and reclaim rent (pool authority or deploy authority)."
      ],
      "discriminator": [
        95,
        189,
        157,
        65,
        127,
        248,
        32,
        205
      ],
      "accounts": [
        {
          "name": "tick_map",
          "docs": [
            "The tick map to close."
          ],
          "writable": true
        },
        {
          "name": "pool",
          "docs": [
            "The pool this tick map belongs to."
          ]
        },
        {
          "name": "authority",
          "docs": [
            "Authority receiving rent — must be pool authority or deploy authority."
          ],
          "writable": true,
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "close_vaults",
      "docs": [
        "Close both vault token accounts and reclaim rent (pool must still exist)."
      ],
      "discriminator": [
        77,
        80,
        35,
        213,
        54,
        178,
        48,
        188
      ],
      "accounts": [
        {
          "name": "pool",
          "docs": [
            "The pool whose vaults are being closed — must still exist for PDA signing."
          ]
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Token X vault PDA."
          ],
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
          "docs": [
            "Token Y vault PDA."
          ],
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
          "docs": [
            "Authority receiving rent — must be pool authority."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for vault X."
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for vault Y."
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
          "docs": [
            "The pool to configure shift parameters for."
          ],
          "writable": true
        },
        {
          "name": "authority",
          "docs": [
            "The pool authority allowed to configure shifting."
          ],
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
        },
        {
          "name": "crank_reward_y",
          "type": "u64"
        }
      ]
    },
    {
      "name": "crank_shift",
      "docs": [
        "Distribution-preserving crank shift. Permissionless — anyone can call.",
        "Removes liquidity from current bins and re-deposits at shifted bins",
        "using stored distribution_weights, preserving the original deposit shape."
      ],
      "discriminator": [
        189,
        105,
        121,
        48,
        106,
        168,
        91,
        38
      ],
      "accounts": [
        {
          "name": "pool",
          "docs": [
            "The pool (read-only — we read active_bin_id and shift config)."
          ],
          "relations": [
            "position",
            "bin_array_src",
            "bin_array_dst",
            "tick_map"
          ]
        },
        {
          "name": "position",
          "docs": [
            "The position to shift (must have shift_mode != 0)."
          ],
          "writable": true
        },
        {
          "name": "bin_array_src",
          "docs": [
            "BinArray containing the position's CURRENT bins (source)."
          ],
          "writable": true
        },
        {
          "name": "bin_array_dst",
          "docs": [
            "BinArray for the SHIFTED bins (destination). May equal bin_array_src."
          ],
          "writable": true
        },
        {
          "name": "tick_map",
          "docs": [
            "Tick map for active-bit updates."
          ],
          "writable": true
        },
        {
          "name": "cranker",
          "docs": [
            "Anyone can crank — permissionless. Pays tx fees only."
          ],
          "signer": true
        }
      ],
      "args": []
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
          "docs": [
            "The pool this bin array belongs to."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array PDA to initialize (seeded by pool + index)."
          ],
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
          "docs": [
            "The pool authority paying for the account rent."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "docs": [
            "Solana system program for account creation."
          ],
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
          "docs": [
            "The pool PDA to initialize (seeded by mint_x + mint_y + bin_step)."
          ],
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
          "name": "token_mint_x",
          "docs": [
            "Mint of token X."
          ]
        },
        {
          "name": "token_mint_y",
          "docs": [
            "Mint of token Y."
          ]
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)."
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)."
          ]
        },
        {
          "name": "authority",
          "docs": [
            "The pool creator/admin who pays for account rent and becomes the authority."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "docs": [
            "Solana system program for account creation."
          ],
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
          "name": "pool",
          "docs": [
            "The pool this position will provide liquidity to."
          ]
        },
        {
          "name": "position",
          "docs": [
            "The position PDA to initialize (seeded by pool + owner + lower_bin_id)."
          ],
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
          "docs": [
            "The LP owner who pays for account rent and owns the position."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "docs": [
            "Solana system program for account creation."
          ],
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
          "docs": [
            "The pool this tick map will track active bins for."
          ],
          "writable": true
        },
        {
          "name": "tick_map",
          "docs": [
            "The tick map PDA to initialize (seeded by pool)."
          ],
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
          "docs": [
            "The pool authority paying for account rent."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "docs": [
            "Solana system program for account creation."
          ],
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
          "docs": [
            "The pool to create vaults for."
          ],
          "writable": true
        },
        {
          "name": "token_mint_x",
          "docs": [
            "Mint of token X (must match pool's token_mint_x)."
          ]
        },
        {
          "name": "token_mint_y",
          "docs": [
            "Mint of token Y (must match pool's token_mint_y)."
          ]
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Token X vault PDA (seeded by pool, authority = pool PDA)."
          ],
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
          "docs": [
            "Token Y vault PDA (seeded by pool, authority = pool PDA)."
          ],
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
          "docs": [
            "The pool authority paying for vault account rent."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)."
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)."
          ]
        },
        {
          "name": "system_program",
          "docs": [
            "Solana system program for account creation."
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "migrate_bin_array",
      "docs": [
        "Migrate a BinArray to the new layout with per-bin total_shares (authority only)."
      ],
      "discriminator": [
        17,
        23,
        159,
        211,
        101,
        184,
        41,
        241
      ],
      "accounts": [
        {
          "name": "pool",
          "docs": [
            "Pool that owns this bin array. Used for authority validation."
          ]
        },
        {
          "name": "bin_array",
          "docs": [
            "The BinArray account to migrate from old (64-byte bins) to new (80-byte bins) layout."
          ],
          "writable": true
        },
        {
          "name": "authority",
          "docs": [
            "The signer authorized to run migrations (pool authority or deploy authority)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "system_program",
          "docs": [
            "Solana system program for rent transfer."
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "migrate_position_v2",
      "docs": [
        "Migrate a v1 position to v2 layout (adds shares, weights, center_bin_id)."
      ],
      "discriminator": [
        11,
        152,
        29,
        73,
        101,
        237,
        46,
        243
      ],
      "accounts": [
        {
          "name": "pool",
          "docs": [
            "The pool this position belongs to (read active_bin_id for center)."
          ],
          "relations": [
            "position",
            "bin_array"
          ]
        },
        {
          "name": "position",
          "docs": [
            "The position to migrate. Realloc from 3176 to 3824 bytes."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "Bin array covering this position's bins (for reading current liquidity)."
          ]
        },
        {
          "name": "owner",
          "docs": [
            "Position owner pays for additional rent."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "position"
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
          "docs": [
            "The pool containing the bins."
          ],
          "writable": true,
          "relations": [
            "tick_map",
            "position"
          ]
        },
        {
          "name": "tick_map",
          "docs": [
            "The tick map tracking active bins (updated on source/dest changes)."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array containing both source and destination bins."
          ],
          "writable": true
        },
        {
          "name": "position",
          "docs": [
            "The LP's position whose liquidity is being moved."
          ],
          "writable": true
        },
        {
          "name": "owner",
          "docs": [
            "The position owner initiating the move."
          ],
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
          "docs": [
            "The pool to pause or unpause."
          ],
          "writable": true
        },
        {
          "name": "authority",
          "docs": [
            "The pool authority who is allowed to toggle pause state."
          ],
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "reconcile_pool",
      "docs": [
        "Reconcile pool liquidity totals by summing actual bin liquidity (authority only)."
      ],
      "discriminator": [
        35,
        112,
        53,
        244,
        17,
        122,
        104,
        191
      ],
      "accounts": [
        {
          "name": "pool",
          "docs": [
            "The pool whose liquidity totals will be recalculated."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array to sum liquidity from and repair bitmap."
          ],
          "writable": true
        },
        {
          "name": "authority",
          "docs": [
            "The pool authority OR the program deploy authority can trigger reconciliation."
          ],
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
          "docs": [
            "The pool to withdraw liquidity from."
          ],
          "writable": true,
          "relations": [
            "tick_map",
            "position"
          ]
        },
        {
          "name": "tick_map",
          "docs": [
            "The tick map tracking active bins (updated when bins become empty)."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array containing the bins to withdraw from."
          ],
          "writable": true
        },
        {
          "name": "position",
          "docs": [
            "The LP's position to withdraw liquidity from."
          ],
          "writable": true
        },
        {
          "name": "token_mint_x",
          "docs": [
            "Mint of token X."
          ]
        },
        {
          "name": "token_mint_y",
          "docs": [
            "Mint of token Y."
          ]
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Pool's token X vault PDA to transfer withdrawn tokens from."
          ],
          "writable": true
        },
        {
          "name": "token_vault_y",
          "docs": [
            "Pool's token Y vault PDA to transfer withdrawn tokens from."
          ],
          "writable": true
        },
        {
          "name": "user_token_x",
          "docs": [
            "User's token X account to receive withdrawn tokens."
          ],
          "writable": true
        },
        {
          "name": "user_token_y",
          "docs": [
            "User's token Y account to receive withdrawn tokens."
          ],
          "writable": true
        },
        {
          "name": "owner",
          "docs": [
            "The LP owner withdrawing liquidity."
          ],
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "token_program_x",
          "docs": [
            "Token program for mint X (Token or Token-2022)."
          ]
        },
        {
          "name": "token_program_y",
          "docs": [
            "Token program for mint Y (Token or Token-2022)."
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
          "docs": [
            "The pool this position belongs to."
          ],
          "relations": [
            "position",
            "bin_array"
          ]
        },
        {
          "name": "position",
          "docs": [
            "The position whose shift mode is being changed."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array covering this position's bins (for updating shift liquidity)."
          ],
          "writable": true
        },
        {
          "name": "owner",
          "docs": [
            "The position owner changing the shift mode."
          ],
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
          "docs": [
            "The pool to swap through."
          ],
          "writable": true,
          "relations": [
            "tick_map"
          ]
        },
        {
          "name": "tick_map",
          "docs": [
            "The tick map for active bin traversal during the swap."
          ],
          "writable": true
        },
        {
          "name": "bin_array",
          "docs": [
            "The bin array containing the active bins for this swap."
          ],
          "writable": true
        },
        {
          "name": "token_mint_x",
          "docs": [
            "Mint of token X."
          ]
        },
        {
          "name": "token_mint_y",
          "docs": [
            "Mint of token Y."
          ]
        },
        {
          "name": "token_vault_x",
          "docs": [
            "Pool's token X vault PDA."
          ],
          "writable": true
        },
        {
          "name": "token_vault_y",
          "docs": [
            "Pool's token Y vault PDA."
          ],
          "writable": true
        },
        {
          "name": "user_token_in",
          "docs": [
            "User's input token account (sends tokens to the pool)."
          ],
          "writable": true
        },
        {
          "name": "user_token_out",
          "docs": [
            "User's output token account (receives tokens from the pool)."
          ],
          "writable": true
        },
        {
          "name": "user",
          "docs": [
            "The user initiating the swap."
          ],
          "signer": true
        },
        {
          "name": "token_program_in",
          "docs": [
            "Token program for the input token (Token or Token-2022)."
          ]
        },
        {
          "name": "token_program_out",
          "docs": [
            "Token program for the output token (Token or Token-2022)."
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
          "docs": [
            "The pool to pause or unpause."
          ],
          "writable": true
        },
        {
          "name": "authority",
          "docs": [
            "The pool authority who is allowed to toggle pause state."
          ],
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
      "name": "CrankShifted",
      "discriminator": [
        31,
        56,
        189,
        190,
        170,
        29,
        230,
        93
      ]
    },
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
      "name": "PoolClosed",
      "discriminator": [
        106,
        46,
        29,
        231,
        42,
        44,
        73,
        119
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
      "name": "PoolReconciled",
      "discriminator": [
        137,
        141,
        41,
        128,
        95,
        42,
        68,
        119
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
      "name": "PositionMigrated",
      "discriminator": [
        20,
        48,
        135,
        253,
        211,
        168,
        242,
        198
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
    },
    {
      "code": 6022,
      "name": "InvalidAccountSize",
      "msg": "Invalid account size"
    },
    {
      "code": 6023,
      "name": "AlreadyInitialized",
      "msg": "Account already migrated"
    },
    {
      "code": 6024,
      "name": "PoolNotEmpty",
      "msg": "Pool still has liquidity, protocol fees, or non-empty vaults"
    },
    {
      "code": 6025,
      "name": "BinArrayNotEmpty",
      "msg": "Bin array still has liquidity"
    },
    {
      "code": 6026,
      "name": "TickMapPoolMismatch",
      "msg": "Tick map does not belong to this pool"
    },
    {
      "code": 6027,
      "name": "VaultNotEmpty",
      "msg": "Vault token account is not empty"
    },
    {
      "code": 6028,
      "name": "PoolAlreadyClosed",
      "msg": "Pool account is already closed"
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
          },
          {
            "name": "total_shares",
            "docs": [
              "Total LP shares outstanding in this bin (for multi-LP support)"
            ],
            "type": "u64"
          },
          {
            "name": "_bin_reserved",
            "docs": [
              "Padding to satisfy 16-byte alignment (u128 requires struct size % 16 == 0)"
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
              "The 64 bins in this array (5120 bytes)"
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
      "name": "CrankShifted",
      "docs": [
        "Emitted when a position is successfully crank-shifted."
      ],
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
            "name": "cranker",
            "type": "pubkey"
          },
          {
            "name": "old_center",
            "type": "i32"
          },
          {
            "name": "new_center",
            "type": "i32"
          },
          {
            "name": "drift",
            "type": "i32"
          },
          {
            "name": "liquidity_moved_x",
            "type": "u64"
          },
          {
            "name": "liquidity_moved_y",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "FeesClaimed",
      "docs": [
        "Emitted when an LP claims accumulated trading fees."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool from which fees were claimed."
            ],
            "type": "pubkey"
          },
          {
            "name": "position",
            "docs": [
              "The position that earned the fees."
            ],
            "type": "pubkey"
          },
          {
            "name": "owner",
            "docs": [
              "The LP owner receiving the fees."
            ],
            "type": "pubkey"
          },
          {
            "name": "fees_x",
            "docs": [
              "Amount of token X fees claimed."
            ],
            "type": "u64"
          },
          {
            "name": "fees_y",
            "docs": [
              "Amount of token Y fees claimed."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "LiquidityAdded",
      "docs": [
        "Emitted when liquidity is added to a position."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool receiving liquidity."
            ],
            "type": "pubkey"
          },
          {
            "name": "position",
            "docs": [
              "The position that received liquidity."
            ],
            "type": "pubkey"
          },
          {
            "name": "owner",
            "docs": [
              "The LP owner who deposited."
            ],
            "type": "pubkey"
          },
          {
            "name": "total_x",
            "docs": [
              "Total token X deposited across all bins."
            ],
            "type": "u64"
          },
          {
            "name": "total_y",
            "docs": [
              "Total token Y deposited across all bins."
            ],
            "type": "u64"
          },
          {
            "name": "bin_count",
            "docs": [
              "Number of bins that received liquidity."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "LiquidityMoved",
      "docs": [
        "Emitted when liquidity is moved between bins within a position."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool where liquidity was moved."
            ],
            "type": "pubkey"
          },
          {
            "name": "position",
            "docs": [
              "The position whose liquidity was moved."
            ],
            "type": "pubkey"
          },
          {
            "name": "owner",
            "docs": [
              "The position owner who initiated the move."
            ],
            "type": "pubkey"
          },
          {
            "name": "move_count",
            "docs": [
              "Number of bin-to-bin moves performed."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "LiquidityParam",
      "docs": [
        "Parameters for adding liquidity to a single bin."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bin_id",
            "docs": [
              "The bin ID to deposit into."
            ],
            "type": "i32"
          },
          {
            "name": "amount_x",
            "docs": [
              "Amount of token X to deposit into this bin."
            ],
            "type": "u64"
          },
          {
            "name": "amount_y",
            "docs": [
              "Amount of token Y to deposit into this bin."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "LiquidityRemoved",
      "docs": [
        "Emitted when liquidity is removed from a position."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool from which liquidity was removed."
            ],
            "type": "pubkey"
          },
          {
            "name": "position",
            "docs": [
              "The position that had liquidity removed."
            ],
            "type": "pubkey"
          },
          {
            "name": "owner",
            "docs": [
              "The LP owner who withdrew."
            ],
            "type": "pubkey"
          },
          {
            "name": "total_x",
            "docs": [
              "Total token X withdrawn across all bins."
            ],
            "type": "u64"
          },
          {
            "name": "total_y",
            "docs": [
              "Total token Y withdrawn across all bins."
            ],
            "type": "u64"
          },
          {
            "name": "bin_count",
            "docs": [
              "Number of bins from which liquidity was removed."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "PoolClosed",
      "docs": [
        "Emitted when an empty pool is closed and rent reclaimed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool account that was closed."
            ],
            "type": "pubkey"
          },
          {
            "name": "authority",
            "docs": [
              "The authority who closed the pool and received rent."
            ],
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "PoolCreated",
      "docs": [
        "Emitted when a new liquidity pool is created."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool account address."
            ],
            "type": "pubkey"
          },
          {
            "name": "authority",
            "docs": [
              "The pool creator/admin authority."
            ],
            "type": "pubkey"
          },
          {
            "name": "token_mint_x",
            "docs": [
              "Mint address of token X."
            ],
            "type": "pubkey"
          },
          {
            "name": "token_mint_y",
            "docs": [
              "Mint address of token Y."
            ],
            "type": "pubkey"
          },
          {
            "name": "bin_step",
            "docs": [
              "Basis points between bin prices (e.g. 10 = 0.10%)."
            ],
            "type": "u16"
          },
          {
            "name": "active_bin_id",
            "docs": [
              "The initial active bin ID (determines starting price)."
            ],
            "type": "i32"
          }
        ]
      }
    },
    {
      "name": "PoolPausedEvent",
      "docs": [
        "Emitted when a pool is paused or unpaused by the authority."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool that was paused/unpaused."
            ],
            "type": "pubkey"
          },
          {
            "name": "authority",
            "docs": [
              "The authority who toggled the pause state."
            ],
            "type": "pubkey"
          },
          {
            "name": "paused",
            "docs": [
              "True if pool is now paused, false if unpaused."
            ],
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "PoolReconciled",
      "docs": [
        "Emitted when pool liquidity totals are reconciled from actual bin data."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool that was reconciled."
            ],
            "type": "pubkey"
          },
          {
            "name": "authority",
            "docs": [
              "The authority who triggered reconciliation."
            ],
            "type": "pubkey"
          },
          {
            "name": "old_total_liquidity_x",
            "docs": [
              "Previous total token X liquidity before reconciliation."
            ],
            "type": "u64"
          },
          {
            "name": "old_total_liquidity_y",
            "docs": [
              "Previous total token Y liquidity before reconciliation."
            ],
            "type": "u64"
          },
          {
            "name": "new_total_liquidity_x",
            "docs": [
              "New total token X liquidity after reconciliation."
            ],
            "type": "u64"
          },
          {
            "name": "new_total_liquidity_y",
            "docs": [
              "New total token Y liquidity after reconciliation."
            ],
            "type": "u64"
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
          },
          {
            "name": "shares_per_bin",
            "docs": [
              "Proportional shares per bin (for crank_shift share-based accounting)"
            ],
            "type": {
              "array": [
                "u64",
                64
              ]
            }
          },
          {
            "name": "distribution_weights",
            "docs": [
              "Original deposit distribution weights in basis points (sum = 10000 for active bins)"
            ],
            "type": {
              "array": [
                "u16",
                64
              ]
            }
          },
          {
            "name": "center_bin_id",
            "docs": [
              "Center bin ID — anchor point for drift calculation in crank_shift"
            ],
            "type": "i32"
          },
          {
            "name": "_crank_padding",
            "docs": [
              "Reserved padding for alignment"
            ],
            "type": {
              "array": [
                "u8",
                4
              ]
            }
          }
        ]
      }
    },
    {
      "name": "PositionClosed",
      "docs": [
        "Emitted when an empty position is closed and rent reclaimed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool the position belonged to."
            ],
            "type": "pubkey"
          },
          {
            "name": "position",
            "docs": [
              "The position account that was closed."
            ],
            "type": "pubkey"
          },
          {
            "name": "owner",
            "docs": [
              "The owner who received the reclaimed rent."
            ],
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "PositionMigrated",
      "docs": [
        "Emitted when a position is migrated to v2 layout."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "old_size",
            "type": "u32"
          },
          {
            "name": "new_size",
            "type": "u32"
          },
          {
            "name": "center_bin_id",
            "type": "i32"
          }
        ]
      }
    },
    {
      "name": "ProtocolFeesClaimed",
      "docs": [
        "Emitted when the pool authority claims accumulated protocol fees."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool from which protocol fees were claimed."
            ],
            "type": "pubkey"
          },
          {
            "name": "authority",
            "docs": [
              "The authority who claimed the fees."
            ],
            "type": "pubkey"
          },
          {
            "name": "fees_x",
            "docs": [
              "Amount of token X protocol fees claimed."
            ],
            "type": "u64"
          },
          {
            "name": "fees_y",
            "docs": [
              "Amount of token Y protocol fees claimed."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ShiftConfigured",
      "docs": [
        "Emitted when bin shifting parameters are configured for a pool."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool whose shift config was updated."
            ],
            "type": "pubkey"
          },
          {
            "name": "authority",
            "docs": [
              "The authority who configured the shift."
            ],
            "type": "pubkey"
          },
          {
            "name": "shift_enabled",
            "docs": [
              "Whether shifting is enabled (0=disabled, 1=enabled)."
            ],
            "type": "u8"
          },
          {
            "name": "shift_default_mode",
            "docs": [
              "Default shift mode for new positions (0=static, 1=right, 2=left, 3=both)."
            ],
            "type": "u8"
          },
          {
            "name": "max_shift_bins",
            "docs": [
              "Maximum bins shifted per bin crossing during swap."
            ],
            "type": "u8"
          },
          {
            "name": "shift_cooldown_slots",
            "docs": [
              "Minimum slots between shift operations (0=no cooldown)."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ShiftModeChanged",
      "docs": [
        "Emitted when a position's shift mode is changed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool this position belongs to."
            ],
            "type": "pubkey"
          },
          {
            "name": "position",
            "docs": [
              "The position whose shift mode was changed."
            ],
            "type": "pubkey"
          },
          {
            "name": "old_mode",
            "docs": [
              "The previous shift mode value."
            ],
            "type": "u8"
          },
          {
            "name": "new_mode",
            "docs": [
              "The new shift mode value (0=static, 1=right, 2=left, 3=both)."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "SwapExecuted",
      "docs": [
        "Emitted when a swap is executed through the pool."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "docs": [
              "The pool where the swap occurred."
            ],
            "type": "pubkey"
          },
          {
            "name": "user",
            "docs": [
              "The user who initiated the swap."
            ],
            "type": "pubkey"
          },
          {
            "name": "amount_in",
            "docs": [
              "Amount of input token sent by the user."
            ],
            "type": "u64"
          },
          {
            "name": "amount_out",
            "docs": [
              "Amount of output token received by the user."
            ],
            "type": "u64"
          },
          {
            "name": "fee",
            "docs": [
              "Total fee charged (LP fee + protocol fee)."
            ],
            "type": "u64"
          },
          {
            "name": "swap_x_to_y",
            "docs": [
              "True if swapping token X for token Y, false otherwise."
            ],
            "type": "bool"
          },
          {
            "name": "active_bin_id",
            "docs": [
              "The active bin ID after the swap completed."
            ],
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
};
