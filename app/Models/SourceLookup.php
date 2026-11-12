<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SourceLookup extends Model
{
    public $timestamps = false;

    protected $guarded = [];

    protected $casts = ['candidates' => 'array', 'fetched_at' => 'datetime', 'expires_at' => 'datetime'];
}
