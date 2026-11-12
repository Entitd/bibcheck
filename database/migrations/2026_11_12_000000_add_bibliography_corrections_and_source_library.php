<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('check_history', function (Blueprint $table) {
            $table->longText('edited_content')->nullable();
            $table->json('corrections')->nullable();
            $table->unsignedInteger('correction_revision')->default(0);
        });
        Schema::create('source_lookups', function (Blueprint $table) {
            $table->id();
            $table->string('lookup_key', 64)->unique();
            $table->string('provider');
            $table->json('candidates');
            $table->timestamp('fetched_at');
            $table->timestamp('expires_at')->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('source_lookups');
        Schema::table('check_history', fn (Blueprint $table) => $table->dropColumn(['edited_content', 'corrections', 'correction_revision']));
    }
};
