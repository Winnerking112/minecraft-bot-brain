const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const mineflayer = require('mineflayer');
const { pathfinder, Movements } = require('mineflayer-pathfinder');
const collectBlock = require('mineflayer-collectblock').plugin;

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*", // Allows your GitHub Pages site to securely talk to this background engine
        methods: ["GET", "POST"]
    }
});

const priceSheet = {
    cobblestone: 1 / 64, oak_log: 1 / 32, birch_log: 1 / 32, spruce_log: 1 / 32,
    coal: 1 / 16, raw_iron: 2 / 8, raw_copper: 1 / 32, raw_gold: 2 / 4,
    redstone: 1 / 32, lapis: 1 / 16, diamond: 5,
    wood_planks: 1 / 64, torches: 1 / 32, chests: 1 / 8,
    iron_pickaxe: 2, diamond_pickaxe: 16, iron_sword: 1, diamond_sword: 11
};

io.on('connection', (socket) => {
    let bot = null;

    socket.on('startBot', (data) => {
        if (bot) {
            socket.emit('status', 'Bot is already keeping a server alive.');
            return;
        }

        socket.emit('status', `Summoning bot to target IP: ${data.ip}...`);

        bot = mineflayer.createBot({
            host: data.ip,
            port: 25565,
            username: 'Server_Keeper_Bot',
            version: '1.20.1'
        });

        bot.loadPlugin(pathfinder);
        bot.loadPlugin(collectBlock);

        bot.on('spawn', () => {
            socket.emit('status', '🟢 Success! Bot joined. Aternos AFK countdown paused.');
            
            setInterval(() => {
                if (bot && bot.entity) {
                    const pos = bot.entity.position;
                    socket.emit('locationUpdate', { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z) });
                }
            }, 1000);

            setInterval(() => {
                if (bot && !bot.pathfinder.isMoving()) {
                    bot.setControlState('left', true);
                    setTimeout(() => { if(bot) bot.setControlState('left', false); }, 500);
                }
            }, 12000);
        });

        bot.on('end', () => {
            socket.emit('status', '🔴 Bot disconnected from the server.');
            bot = null;
        });

        bot.on('error', (err) => {
            socket.emit('status', '⚠️ Error Encountered: ' + err.message);
        });
    });

    socket.on('startTask', async (taskData) => {
        if (!bot) {
            socket.emit('status', 'Deploy the bot before running contracts!');
            return;
        }

        const basePrice = priceSheet[taskData.item] || 1;
        const totalCost = Math.ceil(taskData.amount * basePrice);
        socket.emit('status', `Contract Accepted: Collecting ${taskData.amount}x ${taskData.item}. Total cost: ${totalCost} Emeralds.`);
        
        const mcData = require('minecraft-data')(bot.version);
        const movements = new Movements(bot, mcData);
        bot.pathfinder.setMovements(movements);

        let targetBlockName = taskData.item + '_log';
        if (taskData.item === 'cobblestone') targetBlockName = 'stone';
        if (taskData.item === 'coal') targetBlockName = 'coal_ore';
        if (taskData.item === 'raw_iron') targetBlockName = 'iron_ore';
        if (taskData.item === 'diamond') targetBlockName = 'diamond_ore';

        const blockId = mcData.blocksByName[targetBlockName]?.id;
        let gathered = 0;

        while (gathered < taskData.amount) {
            const targetBlock = bot.findBlock({ matching: blockId, maxDistance: 32 });
            if (!targetBlock) {
                socket.emit('status', 'No resource blocks found nearby. Moving to safety...');
                break;
            }

            try {
                await bot.collectBlock.collect(targetBlock);
                gathered++;
                socket.emit('progress', { pct: Math.round((gathered / taskData.amount) * 100), count: gathered });
            } catch (err) {
                console.log('Pathfinding recalibration required...');
            }
        }
        socket.emit('status', 'Contract Fulfilled! Standing by for payment trading.');
    });
});

server.listen(process.env.PORT || 3000, () => {
    console.log('Backend engine online and awaiting client connection...');
});