import { _decorator, Component, Node, Label, Color, UITransform, view, Vec3, Vec2, Sprite, SpriteFrame, Input, input, EventMouse, EventKeyboard, KeyCode, AudioClip, AudioSource, Texture2D, resources, Layers } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('HelloWorld')
export class HelloWorld extends Component {
    private visibleSize = view.getVisibleSize();
    private ballNode: Node | null = null;
    private paddleNode: Node | null = null;
    private bricks: { node: Node; width: number; height: number }[] = [];
    private velocity = new Vec2(0, 0);
    private baseSpeed = 380;
    private maxSpeed = 820;
    private bounceAccel = 8;
    private timeAccel = 12;
    private bounceCount = 0;
    private aliveTime = 0;
    private ballRadius = 12;
    private paddleSize = new Vec2(180, 22);
    private brickSize = new Vec2(60, 24);
    private brickSpacing = new Vec2(8, 8);
    private status: 'ready' | 'running' | 'paused' | 'over' | 'clear' = 'ready';
    private lives = 3;
    private score = 0;
    private level = 1;
    private scoreLabel: Label | null = null;
    private livesLabel: Label | null = null;
    private statusLabel: Label | null = null;
    private moveDir = 0;
    private ballFrame: SpriteFrame | null = null;
    private paddleFrame: SpriteFrame | null = null;
    private brickFrame: SpriteFrame | null = null;
    private audioSource: AudioSource | null = null;
    private bounceClip: AudioClip | null = null;
    private hitClip: AudioClip | null = null;
    private loseClip: AudioClip | null = null;

    async start() {
        this.prepareRoot();
        await this.loadAssets();
        this.createNodes();
        this.createBricks();
        this.resetBall();
        this.updateHud();
        this.bindInput();
    }

    update(deltaTime: number) {
        if (this.status !== 'running') {
            this.updatePaddleByKeyboard(deltaTime);
            return;
        }
        if (!this.ballNode || !this.paddleNode) {
            return;
        }
        this.aliveTime += deltaTime;
        const targetSpeed = this.getTargetSpeed();
        const dir = this.velocity.clone();
        if (dir.lengthSqr() < 0.0001) {
            return;
        }
        dir.normalize();
        this.velocity = dir.multiplyScalar(targetSpeed);
        const currentPos = this.ballNode.getPosition();
        const nextPos = new Vec3(currentPos.x + this.velocity.x * deltaTime, currentPos.y + this.velocity.y * deltaTime, 0);
        this.ballNode.setPosition(nextPos);
        this.handleWallCollision();
        this.handlePaddleCollision();
        this.handleBrickCollision();
        this.updatePaddleByKeyboard(deltaTime);
    }

    private prepareRoot() {
        const transform = this.node.getComponent(UITransform) || this.node.addComponent(UITransform);
        transform.setContentSize(this.visibleSize);
    }

    private async loadAssets() {
        const [ball, paddle, brick, bounce, hit, lose] = await Promise.all([
            this.loadSpriteFrame('images/ball'),
            this.loadSpriteFrame('images/paddle'),
            this.loadSpriteFrame('images/brick'),
            this.loadAudioClip('audio/bounce'),
            this.loadAudioClip('audio/hit'),
            this.loadAudioClip('audio/lose'),
        ]);
        this.ballFrame = ball;
        this.paddleFrame = paddle;
        this.brickFrame = brick;
        this.bounceClip = bounce;
        this.hitClip = hit;
        this.loseClip = lose;
    }

    private createNodes() {
        this.audioSource = this.node.addComponent(AudioSource);
        this.audioSource.volume = 0.7;
        this.ballNode = this.createSpriteNode('Ball', this.ballFrame, this.ballRadius * 2, this.ballRadius * 2);
        this.paddleNode = this.createSpriteNode('Paddle', this.paddleFrame, this.paddleSize.x, this.paddleSize.y);
        this.paddleNode.setPosition(new Vec3(0, -this.visibleSize.height * 0.35, 0));
        
        this.scoreLabel = this.createLabelNode('ScoreLabel', new Vec3(-this.visibleSize.width * 0.5 + 20, this.visibleSize.height * 0.5 - 30, 0), 20, Color.WHITE);
        if (this.scoreLabel) {
            const trans = this.scoreLabel.node.getComponent(UITransform);
            if (trans) trans.setAnchorPoint(0, 0.5);
        }

        this.livesLabel = this.createLabelNode('LivesLabel', new Vec3(-this.visibleSize.width * 0.5 + 20, this.visibleSize.height * 0.5 - 60, 0), 20, Color.WHITE);
        if (this.livesLabel) {
            const trans = this.livesLabel.node.getComponent(UITransform);
            if (trans) trans.setAnchorPoint(0, 0.5);
        }

        this.statusLabel = this.createLabelNode('StatusLabel', new Vec3(0, -this.visibleSize.height * 0.45, 0), 22, new Color(255, 220, 120, 255));
        if (this.statusLabel) {
            this.statusLabel.string = '点击或按空格开始';
            this.statusLabel.horizontalAlign = 1;
        }
    }

    private createBricks() {
        this.clearBricks();
        const margin = 40;
        const maxCols = 10;
        const maxRows = 5;
        const availableWidth = this.visibleSize.width - margin * 2;
        const totalWidth = maxCols * this.brickSize.x + (maxCols - 1) * this.brickSpacing.x;
        const scale = Math.min(1, availableWidth / totalWidth);
        const brickWidth = this.brickSize.x * scale;
        const brickHeight = this.brickSize.y * scale;
        const spacingX = this.brickSpacing.x * scale;
        const spacingY = this.brickSpacing.y * scale;
        const startX = -availableWidth * 0.5 + brickWidth * 0.5;
        const startY = this.visibleSize.height * 0.5 - 100;
        for (let row = 0; row < maxRows; row++) {
            for (let col = 0; col < maxCols; col++) {
                const brick = this.createSpriteNode(`Brick_${row}_${col}`, this.brickFrame, brickWidth, brickHeight);
                const x = startX + col * (brickWidth + spacingX);
                const y = startY - row * (brickHeight + spacingY);
                brick.setPosition(new Vec3(x, y, 0));
                this.bricks.push({ node: brick, width: brickWidth, height: brickHeight });
            }
        }
    }

    private clearBricks() {
        this.bricks.forEach((brick) => brick.node.destroy());
        this.bricks = [];
    }

    private resetBall() {
        if (!this.ballNode || !this.paddleNode) {
            return;
        }
        const paddlePos = this.paddleNode.getPosition();
        this.ballNode.setPosition(new Vec3(paddlePos.x, paddlePos.y + this.paddleSize.y * 0.5 + this.ballRadius, 0));
        this.velocity = new Vec2(0, 0);
        this.aliveTime = 0;
        this.bounceCount = 0;
        this.status = 'ready';
        if (this.statusLabel) {
            this.statusLabel.string = '点击或按空格开始';
        }
    }

    private launchBall() {
        if (this.status !== 'ready' || !this.ballNode) {
            return;
        }
        const direction = new Vec2(Math.random() * 0.6 - 0.3, 1);
        direction.normalize();
        this.velocity = direction.multiplyScalar(this.baseSpeed);
        this.status = 'running';
        if (this.statusLabel) {
            this.statusLabel.string = '';
        }
    }

    private getTargetSpeed() {
        const boosted = this.baseSpeed + this.bounceCount * this.bounceAccel + this.aliveTime * this.timeAccel;
        return Math.min(this.maxSpeed, boosted);
    }

    private handleWallCollision() {
        if (!this.ballNode) {
            return;
        }
        const pos = this.ballNode.getPosition();
        const halfW = this.visibleSize.width * 0.5;
        const halfH = this.visibleSize.height * 0.5;
        let bounced = false;
        if (pos.x - this.ballRadius <= -halfW) {
            pos.x = -halfW + this.ballRadius;
            this.velocity.x = Math.abs(this.velocity.x);
            bounced = true;
        } else if (pos.x + this.ballRadius >= halfW) {
            pos.x = halfW - this.ballRadius;
            this.velocity.x = -Math.abs(this.velocity.x);
            bounced = true;
        }
        if (pos.y + this.ballRadius >= halfH) {
            pos.y = halfH - this.ballRadius;
            this.velocity.y = -Math.abs(this.velocity.y);
            bounced = true;
        }
        if (pos.y - this.ballRadius <= -halfH) {
            this.onBallLost();
            return;
        }
        if (bounced) {
            this.onBounce();
        }
        this.ballNode.setPosition(pos);
    }

    private handlePaddleCollision() {
        if (!this.ballNode || !this.paddleNode) {
            return;
        }
        const ballPos = this.ballNode.getPosition();
        const paddlePos = this.paddleNode.getPosition();
        const halfW = this.paddleSize.x * 0.5;
        const halfH = this.paddleSize.y * 0.5;
        const hitX = Math.abs(ballPos.x - paddlePos.x) <= halfW + this.ballRadius;
        const hitY = Math.abs(ballPos.y - paddlePos.y) <= halfH + this.ballRadius;
        if (hitX && hitY && this.velocity.y < 0) {
            const offset = (ballPos.x - paddlePos.x) / halfW;
            const clamped = this.clamp(offset, -1, 1);
            const angleX = clamped * 0.9;
            const direction = new Vec2(angleX, 1).normalize();
            this.velocity = direction.multiplyScalar(this.getTargetSpeed());
            ballPos.y = paddlePos.y + halfH + this.ballRadius;
            this.ballNode.setPosition(ballPos);
            this.onBounce();
        }
    }

    private handleBrickCollision() {
        if (!this.ballNode) {
            return;
        }
        const ballPos = this.ballNode.getPosition();
        for (let i = 0; i < this.bricks.length; i++) {
            const brick = this.bricks[i];
            const brickPos = brick.node.getPosition();
            const halfW = brick.width * 0.5;
            const halfH = brick.height * 0.5;
            const hitX = Math.abs(ballPos.x - brickPos.x) <= halfW + this.ballRadius;
            const hitY = Math.abs(ballPos.y - brickPos.y) <= halfH + this.ballRadius;
            if (hitX && hitY) {
                const overlapX = (halfW + this.ballRadius) - Math.abs(ballPos.x - brickPos.x);
                const overlapY = (halfH + this.ballRadius) - Math.abs(ballPos.y - brickPos.y);
                if (overlapX > overlapY) {
                    this.velocity.y = -this.velocity.y;
                } else {
                    this.velocity.x = -this.velocity.x;
                }
                brick.node.destroy();
                this.bricks.splice(i, 1);
                this.score += 10;
                this.onBounce();
                this.playHit();
                this.updateHud();
                if (this.bricks.length === 0) {
                    this.onLevelClear();
                }
                return;
            }
        }
    }

    private onBallLost() {
        this.lives -= 1;
        this.updateHud();
        this.playLose();
        if (this.lives <= 0) {
            this.status = 'over';
            if (this.statusLabel) {
                this.statusLabel.string = '游戏结束，点击重开';
            }
            return;
        }
        this.resetBall();
    }

    private onLevelClear() {
        this.status = 'clear';
        if (this.statusLabel) {
            this.statusLabel.string = '通关，点击继续';
        }
    }

    private nextLevel() {
        this.level += 1;
        this.createBricks();
        this.resetBall();
        this.updateHud();
    }

    private updateHud() {
        if (this.scoreLabel) {
            this.scoreLabel.string = `分数：${this.score}`;
        }
        if (this.livesLabel) {
            this.livesLabel.string = `生命：${this.lives}`;
        }
    }

    private bindInput() {
        input.on(Input.EventType.MOUSE_MOVE, this.onMouseMove, this);
        input.on(Input.EventType.MOUSE_DOWN, this.onMouseDown, this);
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    private onMouseMove(event: EventMouse) {
        if (!this.paddleNode) {
            return;
        }
        const location = event.getUILocation();
        const x = location.x - this.visibleSize.width * 0.5;
        const clampedX = this.clamp(x, -this.visibleSize.width * 0.5 + this.paddleSize.x * 0.5, this.visibleSize.width * 0.5 - this.paddleSize.x * 0.5);
        const paddlePos = this.paddleNode.getPosition();
        this.paddleNode.setPosition(new Vec3(clampedX, paddlePos.y, 0));
        if (this.status === 'ready' && this.ballNode) {
            this.ballNode.setPosition(new Vec3(clampedX, paddlePos.y + this.paddleSize.y * 0.5 + this.ballRadius, 0));
        }
    }

    private onMouseDown() {
        if (this.status === 'ready') {
            this.launchBall();
            return;
        }
        if (this.status === 'clear') {
            this.nextLevel();
            return;
        }
        if (this.status === 'over') {
            this.restartGame();
        }
    }

    private onKeyDown(event: EventKeyboard) {
        if (event.keyCode === KeyCode.KEY_A || event.keyCode === KeyCode.ARROW_LEFT) {
            this.moveDir = -1;
        } else if (event.keyCode === KeyCode.KEY_D || event.keyCode === KeyCode.ARROW_RIGHT) {
            this.moveDir = 1;
        } else if (event.keyCode === KeyCode.SPACE) {
            if (this.status === 'ready') {
                this.launchBall();
            } else if (this.status === 'clear') {
                this.nextLevel();
            } else if (this.status === 'over') {
                this.restartGame();
            }
        } else if (event.keyCode === KeyCode.KEY_P) {
            if (this.status === 'running') {
                this.status = 'paused';
                if (this.statusLabel) {
                    this.statusLabel.string = '暂停';
                }
            } else if (this.status === 'paused') {
                this.status = 'running';
                if (this.statusLabel) {
                    this.statusLabel.string = '';
                }
            }
        }
    }

    private onKeyUp(event: EventKeyboard) {
        if ((event.keyCode === KeyCode.KEY_A || event.keyCode === KeyCode.ARROW_LEFT) && this.moveDir < 0) {
            this.moveDir = 0;
        } else if ((event.keyCode === KeyCode.KEY_D || event.keyCode === KeyCode.ARROW_RIGHT) && this.moveDir > 0) {
            this.moveDir = 0;
        }
    }

    private updatePaddleByKeyboard(deltaTime: number) {
        if (this.moveDir === 0 || !this.paddleNode) {
            return;
        }
        const speed = 520;
        const paddlePos = this.paddleNode.getPosition();
        const nextX = paddlePos.x + this.moveDir * speed * deltaTime;
        const clampedX = this.clamp(nextX, -this.visibleSize.width * 0.5 + this.paddleSize.x * 0.5, this.visibleSize.width * 0.5 - this.paddleSize.x * 0.5);
        this.paddleNode.setPosition(new Vec3(clampedX, paddlePos.y, 0));
        if (this.status === 'ready' && this.ballNode) {
            this.ballNode.setPosition(new Vec3(clampedX, paddlePos.y + this.paddleSize.y * 0.5 + this.ballRadius, 0));
        }
    }

    private restartGame() {
        this.score = 0;
        this.lives = 3;
        this.level = 1;
        this.createBricks();
        this.resetBall();
        this.updateHud();
    }

    private onBounce() {
        this.bounceCount += 1;
        this.playBounce();
    }

    private playBounce() {
        if (this.audioSource && this.bounceClip) {
            this.audioSource.playOneShot(this.bounceClip, 0.6);
        }
    }

    private playHit() {
        if (this.audioSource && this.hitClip) {
            this.audioSource.playOneShot(this.hitClip, 0.8);
        }
    }

    private playLose() {
        if (this.audioSource && this.loseClip) {
            this.audioSource.playOneShot(this.loseClip, 0.9);
        }
    }

    private createSpriteNode(name: string, frame: SpriteFrame | null, width: number, height: number) {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        const sprite = node.addComponent(Sprite);
        sprite.spriteFrame = frame;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        const transform = node.getComponent(UITransform) || node.addComponent(UITransform);
        transform.setContentSize(width, height);
        node.setPosition(new Vec3(0, 0, 0));
        this.node.addChild(node);
        return node;
    }

    private createLabelNode(name: string, position: Vec3, fontSize: number, color: Color) {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        const label = node.addComponent(Label);
        label.fontSize = fontSize;
        label.color = color;
        label.string = '';
        const transform = node.getComponent(UITransform) || node.addComponent(UITransform);
        transform.setContentSize(400, fontSize + 6);
        node.setPosition(position);
        this.node.addChild(node);
        return label;
    }

    private clamp(value: number, min: number, max: number) {
        return Math.max(min, Math.min(max, value));
    }

    private loadSpriteFrame(path: string) {
        return new Promise<SpriteFrame>((resolve) => {
            resources.load(path, Texture2D, (err, asset) => {
                if (err || !asset) {
                    console.warn(`[HelloWorld] Load asset failed: ${path}, using fallback.`);
                    const frame = new SpriteFrame();
                    const tex = new Texture2D();
                    tex.reset({ width: 2, height: 2 });
                    const buffer = new Uint8Array(2 * 2 * 4);
                    buffer.fill(255);
                    tex.uploadData(buffer);
                    frame.texture = tex;
                    resolve(frame);
                    return;
                }
                const frame = new SpriteFrame();
                frame.texture = asset;
                resolve(frame);
            });
        });
    }

    private loadAudioClip(path: string) {
        return new Promise<AudioClip | null>((resolve) => {
            resources.load(path, AudioClip, (err, asset) => {
                if (err || !asset) {
                    console.warn(`[HelloWorld] Load audio failed: ${path}`);
                    resolve(null);
                    return;
                }
                resolve(asset);
            });
        });
    }

    onDestroy() {
        input.off(Input.EventType.MOUSE_MOVE, this.onMouseMove, this);
        input.off(Input.EventType.MOUSE_DOWN, this.onMouseDown, this);
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
    }
}
