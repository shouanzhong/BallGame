import { _decorator, Component, Node, Label, Color, UITransform, view, View, Vec3, Vec2, Sprite, SpriteFrame, Input, input, EventMouse, EventKeyboard, EventTouch, KeyCode, Graphics, Texture2D, resources, Layers, tween, Tween, LabelOutline } from 'cc';
const { ccclass } = _decorator;

type GamePhase = 'ready' | 'shooting' | 'inflight' | 'collecting' | 'resolve' | 'paused' | 'over';
type TargetType = 'normal' | 'bonus' | 'bomb' | 'bouncer';
type BallType = 'normal' | 'fire' | 'ice' | 'bomb' | 'pierce' | 'split' | 'support';

interface BallData {
    node: Node;
    velocity: Vec2;
    active: boolean;
    type: BallType;
    lastHitTarget: TargetData | null;
    lastHitTimer: number;
    splitCount?: number; // Add this to track split count if needed, or rely on type change
}

interface TargetData {
    node: Node;
    type: TargetType;
    hp: number;
    score: number;
    size: Vec2;
    label: Label | null;
    bonusBallType: BallType | null;
    burnRemaining: number;
    burnTickTimer: number;
    burnPulseTimer: number;
    frozenRounds: number;
    burnFxNode: Node | null;
    icePulseTimer: number;
    iceFxNode: Node | null;
    receivedDamageScale: number;
}

@ccclass('BallGame')
export class BallGame extends Component {
    private visibleSize = view.getVisibleSize();
    private phase: GamePhase = 'ready';
    private shooterNode: Node | null = null;
    private shooterBodyNode: Node | null = null;
    private shooterBodyBaseSize = new Vec2(0, 0);
    private aimNode: Node | null = null;
    private aimGraphics: Graphics | null = null;
    private ballsRoot: Node | null = null;
    private targetsRoot: Node | null = null;
    private collectorNode: Node | null = null;
    private collectorGraphics: Graphics | null = null;
    private scoreLabel: Label | null = null;
    private roundLabel: Label | null = null;
    private ballLabel: Label | null = null;
    private statusLabel: Label | null = null;
    private recallButtonNode: Node | null = null;
    private recallButtonLabel: Label | null = null;
    private recallButtonGraphics: Graphics | null = null;
    private comboLayer: Node | null = null;
    private comboLabel: Label | null = null;
    private meteorLabel: Label | null = null;

    private ballFrame: SpriteFrame | null = null;
    private targetFrame: SpriteFrame | null = null;
    private shooterFrame: SpriteFrame | null = null;

    private balls: BallData[] = [];
    private targets: TargetData[] = [];

    private defaultBallCount = 3;
    private ballCount = 3;
    private ballTypes: BallType[] = ['normal', 'fire', 'ice', 'bomb', 'pierce', 'split', 'support'];
    private ballTypeCounts: Record<BallType, number> = { normal: 2, fire: 0, ice: 0, bomb: 0, pierce: 0, split: 1, support: 1 };
    private pendingBallRewards: Record<BallType, number> = { normal: 0, fire: 0, ice: 0, bomb: 0, pierce: 0, split: 0, support: 0 };
    private round = 1;
    private score = 0;
    private comboCount = 0;

    private designWidth = 750;
    private baseBallSpeedRatio = 1.2;
    private maxBallSpeedRatio = 1.6;
    private speedGrowPerRoundRatio = 0.0266666667;
    private baseBallSpeed = 0;
    private ballSpeed = 0;
    private maxBallSpeed = 0;
    private speedGrowPerRound = 0;

    private shootInterval = 0.05;
    private shootingRemaining = 0;
    private shootingTimer = 0;
    private lockedShootDir = new Vec2(0, 1);
    private shootingQueue: BallType[] = [];

    private aimDir = new Vec2(0, 1);
    private minAimAngle = 5;
    private minBounceAngle = 8;
    private burnDuration = 2.4;
    private burnTickInterval = 0.6;
    private burnTickDamage = 1;
    private burnPulseSpeed = 8;
    private freezeChance = 0.35;
    private freezeRounds = 2;
    private icePulseSpeed = 4.5;
    private bombBallDamage = 2;
    private bombBallSplashDamage = 1;
    private hitRepeatCooldown = 0.08;

    private ballRadiusRatio = 0.02;
    private shooterSizeRatio = new Vec2(0.052, 0.052);
    private targetSizeRatio = new Vec2(0.044, 0.0275);
    private targetSpacingRatio = new Vec2(0.002, 0.002);
    private collectorHeightRatio = 0.028;
    private topReservedRatio = 0.2;
    private bottomReservedRatio = 0.2;
    private playAreaTopY = 0;
    private playAreaBottomY = 0;
    private scoreFontRatio = 0.032;
    private roundFontRatio = 0.032;
    private ballFontRatio = 0.03;
    private statusFontRatio = 0.034;
    private recallButtonSizeRatio = new Vec2(0.12, 0.045);
    private collectingSpeedRatio = 2.2;
    private comboFontRatio = 0.06;
    private ballRadius = 10;
    private shooterSize = new Vec2(56, 56);
    private targetSize = new Vec2(48, 30);
    private targetSpacing = new Vec2(2, 2);
    private gridCols = 6;
    private gridCell = new Vec2(64, 40);
    private gridSpacing = new Vec2(8, 8);
    private gridStart = new Vec2(0, 0);
    private rowEnterDuration = 0.22;

    private collectorHeight = 30;
    private collectorY = 0;
    private firstCollectedX: number | null = null;

    private pausedBefore = false;
    private holdSpeedBoost = false;
    private holdSpeedBoostMultiplier = 2;
    private recallButtonSize = new Vec2(120, 48);
    private collectingSpeed = 0;

    async start() {
        this.prepareRoot();
        await this.loadAssets();
        this.createNodes();
        this.resetGame();
        this.bindInput();
        view.on('canvas-resize', this.onViewResize, this);
    }

    update(deltaTime: number) {
        if (this.phase === 'paused') {
            return;
        }
        if (this.phase === 'collecting') {
            this.updateCollecting(deltaTime);
            return;
        }
        this.updateTargetStatuses(deltaTime);
        if (this.phase === 'shooting') {
            this.updateShooting(deltaTime);
        }
        if (this.phase === 'inflight') {
            this.updateBalls(deltaTime);
        }
        if (this.phase === 'resolve') {
            this.resolveRound();
        }
    }

    private prepareRoot() {
        this.visibleSize = view.getVisibleSize();
        this.updateScaleByScreen();
        const transform = this.node.getComponent(UITransform) || this.node.addComponent(UITransform);
        transform.setContentSize(this.visibleSize);
    }

    private updateScaleByScreen() {
        const width = this.visibleSize.width;
        this.ballRadius = width * this.ballRadiusRatio;
        this.shooterSize = new Vec2(width * this.shooterSizeRatio.x, width * this.shooterSizeRatio.y);
        this.targetSize = new Vec2(width * this.targetSizeRatio.x, width * this.targetSizeRatio.y);
        this.targetSpacing = new Vec2(width * this.targetSpacingRatio.x, width * this.targetSpacingRatio.y);
        this.collectorHeight = width * this.collectorHeightRatio;
        const halfH = this.visibleSize.height * 0.5;
        this.playAreaTopY = halfH - this.visibleSize.height * this.topReservedRatio;
        this.playAreaBottomY = -halfH + this.visibleSize.height * this.bottomReservedRatio;
        this.baseBallSpeed = width * this.baseBallSpeedRatio;
        this.maxBallSpeed = width * this.maxBallSpeedRatio;
        this.speedGrowPerRound = width * this.speedGrowPerRoundRatio;
        this.ballSpeed = Math.min(this.maxBallSpeed, this.baseBallSpeed + (this.round - 1) * this.speedGrowPerRound);
        this.collectingSpeed = this.visibleSize.height * this.collectingSpeedRatio;
    }

    private async loadAssets() {
        const [ball, target, shooter] = await Promise.all([
            this.loadSpriteFrame('images/ball'),
            this.loadSpriteFrame('images/brick'),
            this.loadSpriteFrame('images/paddle'),
        ]);
        this.ballFrame = ball;
        this.targetFrame = target;
        this.shooterFrame = shooter;
    }

    private createNodes() {
        this.shooterNode = this.createSpriteNode('Shooter', this.shooterFrame, this.shooterSize.x, this.shooterSize.y);
        this.shooterNode.setPosition(new Vec3(0, 0, 0));
        const shooterSprite = this.shooterNode.getComponent(Sprite);
        if (shooterSprite) {
            shooterSprite.spriteFrame = null;
        }
        this.shooterBodyNode = new Node('ShooterBody');
        this.shooterBodyNode.layer = Layers.Enum.UI_2D;
        this.shooterBodyNode.setPosition(new Vec3(0, 0, 0));
        this.shooterNode.addChild(this.shooterBodyNode);
        const shooterGraphics = this.shooterBodyNode.addComponent(Graphics);
        const baseRadius = this.shooterSize.x * 0.32;
        const barrelWidth = this.shooterSize.x * 0.22;
        const barrelHeight = this.shooterSize.y * 0.55;
        const baseY = -this.shooterSize.y * 0.12;
        shooterGraphics.lineWidth = 2;
        shooterGraphics.fillColor = new Color(80, 180, 255, 255);
        shooterGraphics.strokeColor = new Color(30, 60, 95, 255);
        shooterGraphics.circle(0, baseY, baseRadius);
        shooterGraphics.fill();
        shooterGraphics.stroke();
        const halfBarrel = barrelWidth * 0.5;
        const barrelBottomY = baseY + baseRadius * 0.2;
        const barrelTopY = barrelBottomY + barrelHeight;
        shooterGraphics.moveTo(-halfBarrel, barrelBottomY);
        shooterGraphics.lineTo(-halfBarrel, barrelTopY);
        shooterGraphics.lineTo(halfBarrel, barrelTopY);
        shooterGraphics.lineTo(halfBarrel, barrelBottomY);
        shooterGraphics.close();
        shooterGraphics.fill();
        shooterGraphics.stroke();
        this.shooterBodyBaseSize = this.shooterSize.clone();

        this.aimNode = new Node('AimGuide');
        this.aimNode.layer = Layers.Enum.UI_2D;
        this.aimGraphics = this.aimNode.addComponent(Graphics);
        this.node.addChild(this.aimNode);

        this.ballsRoot = new Node('Balls');
        this.ballsRoot.layer = Layers.Enum.UI_2D;
        this.node.addChild(this.ballsRoot);

        this.targetsRoot = new Node('Targets');
        this.targetsRoot.layer = Layers.Enum.UI_2D;
        this.node.addChild(this.targetsRoot);

        this.collectorNode = new Node('Collector');
        this.collectorNode.layer = Layers.Enum.UI_2D;
        const collectorTrans = this.collectorNode.addComponent(UITransform);
        collectorTrans.setContentSize(this.visibleSize.width, this.collectorHeight);
        this.collectorY = -this.visibleSize.height * 0.5 + this.collectorHeight * 0.5;
        this.collectorNode.setPosition(new Vec3(0, this.collectorY, 0));
        this.collectorGraphics = this.collectorNode.addComponent(Graphics);
        this.node.addChild(this.collectorNode);

        this.scoreLabel = this.createLabelNode('ScoreLabel', new Vec3(0, 0, 0), 20, Color.WHITE);
        if (this.scoreLabel) {
            const trans = this.scoreLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setAnchorPoint(0, 1);
            }
        }
        this.roundLabel = this.createLabelNode('RoundLabel', new Vec3(0, 0, 0), 20, Color.WHITE);
        if (this.roundLabel) {
            const trans = this.roundLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setAnchorPoint(0, 1);
            }
        }
        this.ballLabel = this.createLabelNode('BallLabel', new Vec3(0, 0, 0), 20, Color.WHITE);
        if (this.ballLabel) {
            const trans = this.ballLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setAnchorPoint(0, 1);
            }
        }
        this.statusLabel = this.createLabelNode('StatusLabel', new Vec3(0, 0, 0), 22, new Color(255, 220, 120, 255));
        if (this.statusLabel) {
            this.statusLabel.horizontalAlign = 1;
        }
        this.recallButtonNode = new Node('RecallButton');
        this.recallButtonNode.layer = Layers.Enum.UI_2D;
        const recallTrans = this.recallButtonNode.addComponent(UITransform);
        recallTrans.setContentSize(this.recallButtonSize.x, this.recallButtonSize.y);
        this.recallButtonGraphics = this.recallButtonNode.addComponent(Graphics);
        this.recallButtonLabel = this.createLabelNode('RecallLabel', new Vec3(0, 0, 0), 18, Color.WHITE, this.recallButtonNode);
        if (this.recallButtonLabel) {
            this.recallButtonLabel.string = '回收';
            this.recallButtonLabel.horizontalAlign = 1;
            this.recallButtonLabel.verticalAlign = 1;
        }
        this.recallButtonNode.active = false;
        this.node.addChild(this.recallButtonNode);
        this.comboLayer = new Node('ComboLayer');
        this.comboLayer.layer = Layers.Enum.UI_2D;
        this.node.addChild(this.comboLayer);
        this.comboLabel = this.createLabelNode('ComboLabel', new Vec3(0, 0, 0), 36, new Color(255, 200, 120, 255), this.comboLayer);
        if (this.comboLabel) {
            this.comboLabel.horizontalAlign = 1;
            const trans = this.comboLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setAnchorPoint(0.5, 0.5);
            }
            const outline = this.comboLabel.node.addComponent(LabelOutline);
            outline.color = new Color(60, 40, 20, 255);
            outline.width = 2;
        }

        // Initialize Meteor Label
        this.meteorLabel = this.createLabelNode('MeteorLabel', new Vec3(0, 200, 0), 60, new Color(255, 80, 40, 255), this.node);
        if (this.meteorLabel) {
            this.meteorLabel.string = '天降陨石';
            this.meteorLabel.horizontalAlign = 1;
            const trans = this.meteorLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setAnchorPoint(0.5, 0.5);
            }
            const outline = this.meteorLabel.node.addComponent(LabelOutline);
            outline.color = new Color(100, 20, 10, 255);
            outline.width = 4;
            this.meteorLabel.node.setScale(new Vec3(0, 0, 1));
            this.meteorLabel.node.active = false;
        }

        this.updateLayout(false);
    }

    private resetGame() {
        this.holdSpeedBoost = false;
        this.score = 0;
        this.round = 1;
        this.comboCount = 0;
        // this.ballTypeCounts = { normal: this.defaultBallCount, fire: 0, ice: 0, bomb: 0, pierce: 0, split: 0, support: 0 };
        this.ballTypeCounts = { normal: 2, fire: 0, ice: 0, bomb: 0, pierce: 0, split: 1, support: 1 };
        this.pendingBallRewards = { normal: 0, fire: 0, ice: 0, bomb: 0, pierce: 0, split: 0, support: 0 };
        this.refreshBallCount();
        this.ballSpeed = this.baseBallSpeed;
        this.firstCollectedX = null;
        this.clearTargets();
        this.clearBalls();
        this.computeGridLayout();
        this.updateLayout(false);
        this.spawnInitialRows(4);
        this.setShooterX(0);
        this.comboCount = 0;
        this.updateComboDisplay(false);
        this.phase = 'ready';
        this.updateRecallButtonState();
        this.updateHud();
        this.updateComboDisplay(true);
        this.updateStatus('拖动瞄准，点击发射');
        this.updateAimGuide();
    }

    private updateHud() {
        if (this.scoreLabel) {
            this.scoreLabel.string = `分数：${this.score}`;
        }
        if (this.roundLabel) {
            this.roundLabel.string = `回合：${this.round}`;
        }
        if (this.ballLabel) {
            const counts = this.ballTypeCounts;
            this.ballLabel.string = `球数：${this.ballCount}（普${counts.normal} 火${counts.fire} 冰${counts.ice} 爆${counts.bomb} 穿${counts.pierce} 裂${counts.split} 辅${counts.support}）`;
        }
    }

    private updateComboDisplay(animate: boolean) {
        if (!this.comboLabel) {
            return;
        }
        const node = this.comboLabel.node;
        node.setScale(new Vec3(1, 1, 1));
        Tween.stopAllByTarget(node);
        let shouldShow = false;
        if (this.comboCount < 10) {
            shouldShow = false;
        } else if (this.comboCount < 100) {
            shouldShow = this.comboCount % 10 === 0;
        } else if (this.comboCount > 100) {
            shouldShow = true;
        }
        if (!shouldShow) {
            if (this.comboLabel.string !== '') {
                this.startComboHideDelay();
            }
            return;
        }
        this.comboLabel.string = `${this.comboCount} 连击`;
        if (!animate) {
            return;
        }
        tween(node)
            .to(0.12, { scale: new Vec3(1.28, 1.28, 1) }, { easing: 'quadOut' })
            .to(0.18, { scale: new Vec3(1, 1, 1) }, { easing: 'elasticOut' })
            .start();
    }

    private startComboHideDelay() {
        if (!this.comboLabel) {
            return;
        }
        const node = this.comboLabel.node;
        Tween.stopAllByTarget(node);
        node.setScale(new Vec3(1, 1, 1));
        tween(node)
            .delay(3)
            .call(() => {
                if (this.comboLabel) {
                    this.comboLabel.string = '';
                }
            })
            .start();
    }

    private increaseComboCount() {
        this.comboCount += 1;
        this.updateComboDisplay(true);
        if (this.comboCount > 0 && this.comboCount % 30 === 0) {
            this.triggerMeteorShower();
        }
    }

    private refreshBallCount() {
        this.ballCount = this.ballTypes.reduce((sum, type) => sum + this.ballTypeCounts[type], 0);
    }

    private updateStatus(text: string) {
        if (this.statusLabel) {
            this.statusLabel.string = text;
        }
    }

    private buildShootingQueue() {
        this.shootingQueue = [];
        for (const type of this.ballTypes) {
            const count = this.ballTypeCounts[type];
            for (let i = 0; i < count; i++) {
                this.shootingQueue.push(type);
            }
        }
    }

    private bindInput() {
        input.on(Input.EventType.MOUSE_MOVE, this.onMouseMove, this);
        input.on(Input.EventType.MOUSE_DOWN, this.onMouseDown, this);
        input.on(Input.EventType.TOUCH_START, this.onTouchStart, this);
        input.on(Input.EventType.TOUCH_END, this.onTouchEnd, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.onTouchEnd, this);
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    private onViewResize() {
        const prevGridStart = this.gridStart.clone();
        const prevStep = new Vec2(this.gridCell.x + this.gridSpacing.x, this.gridCell.y + this.gridSpacing.y);
        this.prepareRoot();
        this.computeGridLayout();
        this.updateLayout(true, prevGridStart, prevStep);
        this.updateAimGuide();
    }

    private updateLayout(keepTargets: boolean, prevGridStart?: Vec2, prevStep?: Vec2) {
        const halfW = this.visibleSize.width * 0.5;
        const halfH = this.visibleSize.height * 0.5;
        if (this.shooterNode) {
            const shooterTrans = this.shooterNode.getComponent(UITransform);
            if (shooterTrans) {
                shooterTrans.setContentSize(this.shooterSize.x, this.shooterSize.y);
            }
            if (this.shooterBodyNode) {
                const base = Math.max(1, this.shooterBodyBaseSize.x);
                const scale = this.shooterSize.x / base;
                this.shooterBodyNode.setScale(new Vec3(scale, scale, 1));
            }
            const shooterY = this.playAreaBottomY + this.shooterSize.y * 0.5 + 2;
            const shooterPos = this.shooterNode.getPosition();
            this.shooterNode.setPosition(new Vec3(shooterPos.x, shooterY, 0));
            this.setShooterX(shooterPos.x);
        }
        if (this.collectorNode) {
            const collectorTrans = this.collectorNode.getComponent(UITransform);
            if (collectorTrans) {
                collectorTrans.setContentSize(this.visibleSize.width, this.collectorHeight);
            }
            this.collectorY = this.playAreaBottomY - this.collectorHeight * 0.5;
            this.collectorNode.setPosition(new Vec3(0, this.collectorY, 0));
            if (this.collectorGraphics) {
                const width = this.visibleSize.width;
                const height = this.collectorHeight;
                this.collectorGraphics.clear();
                this.collectorGraphics.fillColor = new Color(40, 45, 50, 255);
                this.collectorGraphics.rect(-width * 0.5, -height * 0.5, width, height);
                this.collectorGraphics.fill();
            }
        }
        const leftX = -halfW + 20;
        const topY = halfH - 20;
        const width = this.visibleSize.width;
        const scoreFont = Math.round(width * this.scoreFontRatio);
        const roundFont = Math.round(width * this.roundFontRatio);
        const ballFont = Math.round(width * this.ballFontRatio);
        const statusFont = Math.round(width * this.statusFontRatio);
        const comboFont = Math.round(width * this.comboFontRatio);
        const lineGap = Math.max(22, Math.round(scoreFont * 1.25));
        if (this.scoreLabel) {
            this.scoreLabel.fontSize = scoreFont;
            this.scoreLabel.lineHeight = Math.round(scoreFont * 1.25);
            const trans = this.scoreLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setContentSize(trans.contentSize.width, this.scoreLabel.lineHeight + 10);
            }
            this.scoreLabel.node.setPosition(new Vec3(leftX, topY, 0));
        }
        if (this.roundLabel) {
            this.roundLabel.fontSize = roundFont;
            this.roundLabel.lineHeight = Math.round(roundFont * 1.25);
            const trans = this.roundLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setContentSize(trans.contentSize.width, this.roundLabel.lineHeight + 10);
            }
            this.roundLabel.node.setPosition(new Vec3(leftX, topY - lineGap, 0));
        }
        if (this.ballLabel) {
            this.ballLabel.fontSize = ballFont;
            this.ballLabel.lineHeight = Math.round(ballFont * 1.25);
            const trans = this.ballLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setContentSize(trans.contentSize.width, this.ballLabel.lineHeight + 10);
            }
            this.ballLabel.node.setPosition(new Vec3(leftX, topY - lineGap * 2, 0));
        }
        if (this.comboLabel) {
            this.comboLabel.fontSize = comboFont;
            this.comboLabel.lineHeight = Math.round(comboFont * 1.25);
            const trans = this.comboLabel.node.getComponent(UITransform);
            if (trans) {
                const outline = this.comboLabel.node.getComponent(LabelOutline);
                const outlinePad = outline ? outline.width * 2 : 0;
                trans.setContentSize(trans.contentSize.width, Math.ceil((this.comboLabel.lineHeight + 14 + outlinePad) * 1.28));
            }
            this.comboLabel.node.setPosition(new Vec3(0, 0, 0));
        }
        if (this.statusLabel) {
            this.statusLabel.fontSize = statusFont;
            this.statusLabel.lineHeight = Math.round(statusFont * 1.25);
            const trans = this.statusLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setContentSize(trans.contentSize.width, this.statusLabel.lineHeight + 10);
            }
            this.statusLabel.node.setPosition(new Vec3(0, -halfH + 20, 0));
        }
        if (this.meteorLabel) {
            this.meteorLabel.node.setPosition(new Vec3(0, halfH - 150, 0));
            const meteorFont = Math.round(width * 0.12);
            this.meteorLabel.fontSize = meteorFont;
            this.meteorLabel.lineHeight = Math.round(meteorFont * 1.25);
            const trans = this.meteorLabel.node.getComponent(UITransform);
            if (trans) {
                trans.setContentSize(trans.contentSize.width, this.meteorLabel.lineHeight + 20);
            }
        }
        this.updateRecallButtonLayout();
        if (keepTargets && prevGridStart && prevStep) {
            const stepX = prevStep.x;
            const stepY = prevStep.y;
            const nextStepX = this.gridCell.x + this.gridSpacing.x;
            const nextStepY = this.gridCell.y + this.gridSpacing.y;
            for (const target of this.targets) {
                const pos = target.node.getPosition();
                const col = Math.round((pos.x - prevGridStart.x) / stepX);
                const row = Math.round((prevGridStart.y - pos.y) / stepY);
                const x = this.gridStart.x + col * nextStepX;
                const y = this.gridStart.y - row * nextStepY;
                target.node.setPosition(new Vec3(x, y, 0));
                const trans = target.node.getComponent(UITransform);
                if (trans) {
                    trans.setContentSize(this.gridCell.x, this.gridCell.y);
                }
                if (target.label) {
                    const base = target.type === 'normal' ? 0.55 : 0.45;
                    target.label.fontSize = Math.round(this.gridCell.y * base);
                }
                target.size = this.gridCell.clone();
            }
        }
        if (this.balls.length > 0) {
            const ballSize = this.ballRadius * 2;
            for (const ball of this.balls) {
                const ballTrans = ball.node.getComponent(UITransform);
                if (ballTrans) {
                    ballTrans.setContentSize(ballSize, ballSize);
                }
            }
        }
    }

    private updateRecallButtonLayout() {
        if (!this.recallButtonNode) {
            return;
        }
        const width = this.visibleSize.width;
        const size = new Vec2(width * this.recallButtonSizeRatio.x, width * this.recallButtonSizeRatio.y);
        this.recallButtonSize = size;
        const trans = this.recallButtonNode.getComponent(UITransform);
        if (trans) {
            trans.setContentSize(size.x, size.y);
        }
        const shooterPos = this.shooterNode ? this.shooterNode.getPosition() : new Vec3(0, this.playAreaBottomY + this.shooterSize.y * 0.5 + 2, 0);
        const offset = Math.max(8, width * 0.012);
        const halfW = this.visibleSize.width * 0.5;
        let x = shooterPos.x + this.shooterSize.x * 0.5 + size.x * 0.5 + offset;
        x = this.clamp(x, -halfW + size.x * 0.5, halfW - size.x * 0.5);
        this.recallButtonNode.setPosition(new Vec3(x, shooterPos.y, 0));
        if (this.recallButtonGraphics) {
            this.recallButtonGraphics.clear();
            this.recallButtonGraphics.fillColor = new Color(70, 140, 220, 255);
            this.recallButtonGraphics.strokeColor = new Color(30, 60, 100, 255);
            this.recallButtonGraphics.lineWidth = 2;
            this.recallButtonGraphics.rect(-size.x * 0.5, -size.y * 0.5, size.x, size.y);
            this.recallButtonGraphics.fill();
            this.recallButtonGraphics.stroke();
        }
        if (this.recallButtonLabel) {
            const fontSize = Math.round(size.y * 0.55);
            this.recallButtonLabel.fontSize = fontSize;
            this.recallButtonLabel.lineHeight = Math.round(fontSize * 1.25);
            const labelTrans = this.recallButtonLabel.node.getComponent(UITransform);
            if (labelTrans) {
                labelTrans.setContentSize(size.x, size.y);
            }
            this.recallButtonLabel.node.setPosition(new Vec3(0, 0, 0));
        }
        this.updateRecallButtonState();
    }

    private updateRecallButtonState() {
        if (this.recallButtonNode) {
            this.recallButtonNode.active = this.phase === 'inflight';
        }
    }

    private isRecallButtonHit(location: Vec2) {
        if (!this.recallButtonNode || !this.recallButtonNode.active) {
            return false;
        }
        const trans = this.recallButtonNode.getComponent(UITransform);
        if (!trans) {
            return false;
        }
        const halfW = trans.contentSize.width * 0.5;
        const halfH = trans.contentSize.height * 0.5;
        const pos = this.recallButtonNode.getPosition();
        return location.x >= pos.x - halfW && location.x <= pos.x + halfW && location.y >= pos.y - halfH && location.y <= pos.y + halfH;
    }

    private startCollecting() {
        if (this.phase !== 'inflight') {
            return;
        }
        this.phase = 'collecting';
        this.holdSpeedBoost = false;
        this.updateRecallButtonState();
        this.updateStatus('回收中...');
        this.clearAimGuide();
    }

    private updateCollecting(deltaTime: number) {
        if (!this.shooterNode) {
            return;
        }
        const shooterPos = this.shooterNode.getPosition();
        const target = new Vec3(shooterPos.x, this.collectorY, 0);
        const speed = this.collectingSpeed;
        let activeCount = 0;
        for (const ball of this.balls) {
            if (!ball.active) {
                continue;
            }
            activeCount += 1;
            const pos = ball.node.getPosition();
            const dx = target.x - pos.x;
            const dy = target.y - pos.y;
            const dist = Math.hypot(dx, dy);
            if (dist <= speed * deltaTime || dist < 0.001) {
                ball.node.setPosition(new Vec3(target.x, target.y, 0));
                this.collectBall(ball);
                continue;
            }
            const nx = dx / dist;
            const ny = dy / dist;
            ball.node.setPosition(new Vec3(pos.x + nx * speed * deltaTime, pos.y + ny * speed * deltaTime, 0));
        }
        if (activeCount === 0) {
            this.phase = 'resolve';
            this.updateRecallButtonState();
            this.resolveRound();
        }
    }

    private onMouseMove(event: EventMouse) {
        if (this.phase !== 'ready') {
            return;
        }
        const location = event.getUILocation();
        const x = location.x - this.visibleSize.width * 0.5;
        const y = location.y - this.visibleSize.height * 0.5;
        if (!this.shooterNode) {
            return;
        }
        const origin = this.getShootOrigin();
        const dir = new Vec2(x - origin.x, y - origin.y);
        this.aimDir = this.clampAimDir(dir);
        this.updateAimGuide();
    }

    private onMouseDown(event: EventMouse) {
        if (this.phase === 'collecting') {
            return;
        }
        const location = event.getUILocation();
        const pos = new Vec2(location.x - this.visibleSize.width * 0.5, location.y - this.visibleSize.height * 0.5);
        if (this.phase === 'inflight' && this.isRecallButtonHit(pos)) {
            this.startCollecting();
            return;
        }
        if (this.phase === 'ready') {
            this.startShooting();
        } else if (this.phase === 'over') {
            this.resetGame();
        }
    }

    private onTouchStart(event: EventTouch) {
        if (this.phase === 'collecting') {
            return;
        }
        const location = event.getUILocation();
        const pos = new Vec2(location.x - this.visibleSize.width * 0.5, location.y - this.visibleSize.height * 0.5);
        if (this.phase === 'inflight' && this.isRecallButtonHit(pos)) {
            this.startCollecting();
            return;
        }
        if (this.phase === 'shooting' || this.phase === 'inflight') {
            this.holdSpeedBoost = true;
        }
    }

    private onTouchEnd(_event: EventTouch) {
        if (this.phase === 'collecting') {
            return;
        }
        this.holdSpeedBoost = false;
    }

    private onKeyDown(event: EventKeyboard) {
        if (this.phase === 'collecting') {
            return;
        }
        if (event.keyCode === KeyCode.SPACE) {
            if (this.phase === 'ready') {
                this.startShooting();
            } else if (this.phase === 'over') {
                this.resetGame();
            }
        } else if (event.keyCode === KeyCode.KEY_P) {
            if (this.phase !== 'paused') {
                this.pausedBefore = this.phase === 'ready';
                this.phase = 'paused';
                this.updateRecallButtonState();
                this.updateStatus('暂停');
            } else {
                this.phase = this.pausedBefore ? 'ready' : 'inflight';
                this.updateRecallButtonState();
                this.updateStatus(this.phase === 'ready' ? '拖动瞄准，点击发射' : '');
                if (this.phase === 'ready') {
                    this.updateAimGuide();
                }
            }
        } else if (event.keyCode === KeyCode.KEY_R) {
            this.resetGame();
        }
    }

    private startShooting() {
        if (this.phase !== 'ready') {
            return;
        }
        this.holdSpeedBoost = false;
        this.comboCount = 0;
        if (this.comboLabel) {
            const comboNode = this.comboLabel.node;
            Tween.stopAllByTarget(comboNode);
            comboNode.setScale(new Vec3(1, 1, 1));
            this.comboLabel.string = '';
        }
        this.updateComboDisplay(false);
        this.phase = 'shooting';
        this.updateRecallButtonState();
        this.buildShootingQueue();
        this.shootingRemaining = this.shootingQueue.length;
        this.shootingTimer = 0;
        this.lockedShootDir = this.aimDir.clone();
        this.firstCollectedX = null;
        this.updateStatus('');
        this.clearAimGuide();
    }

    private updateShooting(deltaTime: number) {
        this.shootingTimer += deltaTime;
        while (this.shootingRemaining > 0 && this.shootingTimer >= this.shootInterval) {
            this.shootingTimer -= this.shootInterval;
            const nextType = this.shootingQueue.shift() || 'normal';
            this.spawnBall(this.lockedShootDir, nextType);
            this.shootingRemaining -= 1;
        }
        if (this.shootingRemaining === 0) {
            this.phase = 'inflight';
            this.updateRecallButtonState();
        }
        this.updateBalls(deltaTime);
    }

    private updateBalls(deltaTime: number) {
        let activeCount = 0;
        const moveSteps = (this.holdSpeedBoost && (this.phase === 'shooting' || this.phase === 'inflight')) ? this.holdSpeedBoostMultiplier : 1;
        for (const ball of this.balls) {
            if (!ball.active) {
                continue;
            }
            activeCount += 1;
            if (ball.lastHitTimer > 0) {
                ball.lastHitTimer = Math.max(0, ball.lastHitTimer - deltaTime);
                if (ball.lastHitTimer === 0) {
                    ball.lastHitTarget = null;
                }
            }
            for (let step = 0; step < moveSteps; step++) {
                const pos = ball.node.getPosition();
                const nextPos = new Vec3(pos.x + ball.velocity.x * deltaTime, pos.y + ball.velocity.y * deltaTime, 0);
                ball.node.setPosition(nextPos);
                this.handleWallCollision(ball);
                if (!ball.active) {
                    break;
                }
                this.handleTargetCollision(ball);
                if (!ball.active) {
                    break;
                }
            }
        }
        if (activeCount === 0 && this.phase === 'inflight') {
            this.phase = 'resolve';
            this.updateRecallButtonState();
        }
    }

    private resolveRound() {
        this.phase = 'resolve';
        this.holdSpeedBoost = false;
        for (const type of this.ballTypes) {
            if (this.pendingBallRewards[type] > 0) {
                this.ballTypeCounts[type] += this.pendingBallRewards[type];
                this.pendingBallRewards[type] = 0;
            }
        }
        this.refreshBallCount();
        this.updateFrozenRounds();
        this.round += 1;
        this.ballSpeed = Math.min(this.maxBallSpeed, this.ballSpeed + this.speedGrowPerRound);
        const lowestFrozenRow = this.getLowestFrozenRowIndex();
        this.moveTargetsDown(lowestFrozenRow);
        if (lowestFrozenRow === null) {
            this.spawnRow();
        }
        if (this.checkFailLine()) {
            this.gameOver();
            return;
        }
        if (this.firstCollectedX !== null) {
            this.setShooterX(this.firstCollectedX);
        }
        this.phase = 'ready';
        this.updateRecallButtonState();
        this.updateHud();
        this.updateStatus('拖动瞄准，点击发射');
        this.updateAimGuide();
    }

    private gameOver() {
        this.phase = 'over';
        this.holdSpeedBoost = false;
        this.updateRecallButtonState();
        this.updateStatus('失败，点击或按空格重开');
    }

    private setShooterX(x: number) {
        if (!this.shooterNode) {
            return;
        }
        const halfW = this.visibleSize.width * 0.5;
        const clampedX = this.clamp(x, -halfW + this.shooterSize.x * 0.5, halfW - this.shooterSize.x * 0.5);
        const pos = this.shooterNode.getPosition();
        this.shooterNode.setPosition(new Vec3(clampedX, pos.y, 0));
        this.updateRecallButtonLayout();
    }

    private getShootOrigin() {
        if (!this.shooterNode) {
            return new Vec3(0, 0, 0);
        }
        const shooterPos = this.shooterNode.getPosition();
        return new Vec3(shooterPos.x, shooterPos.y + this.shooterSize.y * 0.5 + this.ballRadius + 2, 0);
    }

    private spawnBall(direction: Vec2, type: BallType) {
        if (!this.ballsRoot || !this.shooterNode) {
            return;
        }
        let ball = this.balls.find((item) => !item.active);
        if (!ball) {
            const node = this.createSpriteNode('Ball', this.ballFrame, this.ballRadius * 2, this.ballRadius * 2, this.ballsRoot);
            ball = { node, velocity: new Vec2(0, 0), active: false, type: 'normal', lastHitTarget: null, lastHitTimer: 0 };
            this.balls.push(ball);
        }
        ball.active = true;
        const origin = this.getShootOrigin();
        ball.node.setPosition(new Vec3(origin.x, origin.y, 0));
        ball.velocity = direction.clone().normalize().multiplyScalar(this.ballSpeed);
        ball.type = type;
        ball.lastHitTarget = null;
        ball.lastHitTimer = 0;
        const sprite = ball.node.getComponent(Sprite);
        if (sprite) {
            sprite.color = this.getBallColor(type);
        }
    }

    private handleWallCollision(ball: BallData) {
        const halfW = this.visibleSize.width * 0.5;
        const halfH = this.visibleSize.height * 0.5;
        const leftX = -halfW + this.ballRadius;
        const rightX = halfW - this.ballRadius;
        const topY = this.playAreaTopY - this.ballRadius;
        const collectorLine = this.playAreaBottomY + this.ballRadius;
        const pos = ball.node.getPosition();
        let bounced = false;
        if (pos.x <= leftX) {
            pos.x = leftX;
            ball.velocity.x = Math.abs(ball.velocity.x);
            bounced = true;
        } else if (pos.x >= rightX) {
            pos.x = rightX;
            ball.velocity.x = -Math.abs(ball.velocity.x);
            bounced = true;
        }
        if (pos.y >= topY) {
            pos.y = topY;
            ball.velocity.y = -Math.abs(ball.velocity.y);
            bounced = true;
        }
        if (pos.y <= collectorLine) {
            this.collectBall(ball);
            return;
        }
        if (bounced) {
            ball.velocity = this.enforceMinBounceAngle(ball.velocity);
        }
        ball.node.setPosition(pos);
    }

    private handleTargetCollision(ball: BallData) {
        const ballPos = ball.node.getPosition();
        for (let i = 0; i < this.targets.length; i++) {
            const target = this.targets[i];
            if (ball.lastHitTarget === target && ball.lastHitTimer > 0) {
                continue;
            }
            const targetPos = target.node.getPosition();
            const halfW = target.size.x * 0.5;
            const halfH = target.size.y * 0.5;
            const hitX = Math.abs(ballPos.x - targetPos.x) <= halfW + this.ballRadius;
            const hitY = Math.abs(ballPos.y - targetPos.y) <= halfH + this.ballRadius;
            if (!hitX || !hitY) {
                continue;
            }
            ball.lastHitTarget = target;
            ball.lastHitTimer = this.hitRepeatCooldown;
            this.increaseComboCount();
            if (ball.type === 'split') {
                this.splitBall(ball);
            }
            if (target.type === 'bouncer') {
                const speed = ball.velocity.length();
                const angleDeg = ballPos.x >= targetPos.x ? 60 : 120;
                const rad = angleDeg * Math.PI / 180;
                ball.velocity = new Vec2(Math.cos(rad), Math.sin(rad)).normalize().multiplyScalar(speed);
                ball.velocity = this.enforceMinBounceAngle(ball.velocity);
                const alive = this.applyDamageToTarget(target, 1, true);
                if (alive) {
                    this.applyBallStatusEffects(ball, target);
                }
                this.updateHud();
                ball.node.setPosition(ballPos);
                if (ball.type === 'bomb') {
                    this.collectBall(ball);
                }
                return;
            }
            if (ball.type !== 'pierce' && ball.type !== 'bomb') {
                const overlapX = (halfW + this.ballRadius) - Math.abs(ballPos.x - targetPos.x);
                const overlapY = (halfH + this.ballRadius) - Math.abs(ballPos.y - targetPos.y);
                if (overlapX > overlapY) {
                    ball.velocity.y = -ball.velocity.y;
                } else {
                    ball.velocity.x = -ball.velocity.x;
                }
                ball.velocity = this.enforceMinBounceAngle(ball.velocity);
            }
            if (target.type === 'bonus') {
                const rewardType = target.bonusBallType || 'normal';
                this.pendingBallRewards[rewardType] += 1;
                this.score += target.score;
                this.removeTargetAt(i);
                this.updateHud();
                if (ball.type === 'bomb') {
                    this.collectBall(ball);
                }
                if (ball.type === 'pierce') {
                    this.nudgeBallForward(ball, target);
                }
                return;
            }
            if (target.type === 'bomb') {
                this.score += target.score;
                this.explodeAt(targetPos);
                this.updateHud();
                if (ball.type === 'bomb') {
                    this.collectBall(ball);
                }
                if (ball.type === 'pierce') {
                    this.nudgeBallForward(ball, target);
                }
                return;
            }
            if (ball.type === 'bomb') {
                this.applyBombBallHit(targetPos, target);
            } else {
                const alive = this.applyDamageToTarget(target, 1, true);
                if (alive) {
                    this.applyBallStatusEffects(ball, target);
                }
            }
            this.updateHud();
            if (ball.type === 'bomb') {
                this.collectBall(ball);
            }
            if (ball.type === 'pierce') {
                this.nudgeBallForward(ball, target);
            }
            return;
        }
    }

    private splitBall(ball: BallData) {
        ball.type = 'normal';
        const sprite = ball.node.getComponent(Sprite);
        if (sprite) {
            sprite.color = this.getBallColor('normal');
        }

        const angle1 = (Math.random() * 20 + 5);
        const angle2 = -(Math.random() * 20 + 5);
        this.spawnSplitChild(ball, angle1);
        this.spawnSplitChild(ball, angle2);
    }

    private spawnSplitChild(parent: BallData, angleOffset: number) {
        if (!this.ballsRoot) {
            return;
        }
        let ball = this.balls.find((item) => !item.active);
        if (!ball) {
            const node = this.createSpriteNode('Ball', this.ballFrame, this.ballRadius * 2, this.ballRadius * 2, this.ballsRoot);
            ball = { node, velocity: new Vec2(0, 0), active: false, type: 'normal', lastHitTarget: null, lastHitTimer: 0 };
            this.balls.push(ball);
        }
        ball.active = true;
        ball.node.setPosition(parent.node.getPosition());
        const speed = parent.velocity.length();
        const rad = Math.atan2(parent.velocity.y, parent.velocity.x) + angleOffset * Math.PI / 180;
        ball.velocity = new Vec2(Math.cos(rad), Math.sin(rad)).normalize().multiplyScalar(speed);
        ball.type = 'normal';
        ball.lastHitTarget = parent.lastHitTarget;
        ball.lastHitTimer = parent.lastHitTimer;
        const sprite = ball.node.getComponent(Sprite);
        if (sprite) {
            sprite.color = this.getBallColor('normal');
        }
    }

    private triggerMeteorShower() {
        if (this.targets.length === 0) {
            return;
        }
        this.showMeteorLabelEffect();
        const centerTarget = this.targets[Math.floor(Math.random() * this.targets.length)];
        const centerPos = centerTarget.node.getPosition();
        const radius = (this.gridCell.x + this.gridSpacing.x) * 2.5;
        this.showMeteorEffect(centerPos);
        for (let i = this.targets.length - 1; i >= 0; i--) {
            const target = this.targets[i];
            const pos = target.node.getPosition();
            if (Math.hypot(pos.x - centerPos.x, pos.y - centerPos.y) <= radius) {
                this.applyDamageToTarget(target, 5, true);
            }
        }
        this.updateHud();
    }

    private showMeteorLabelEffect() {
        if (!this.meteorLabel) {
            return;
        }
        const node = this.meteorLabel.node;
        Tween.stopAllByTarget(node);
        node.active = true;
        node.setScale(new Vec3(0, 0, 1));
        
        tween(node)
            .to(0.3, { scale: new Vec3(1.5, 1.5, 1) }, { easing: 'elasticOut' })
            .delay(0.1)
            .to(0.1, { scale: new Vec3(1.6, 1.6, 1) }) // small bounce
            .to(0.1, { scale: new Vec3(1.5, 1.5, 1) })
            .delay(0.5)
            .to(0.2, { scale: new Vec3(0, 0, 1) }, { easing: 'backIn' })
            .call(() => {
                node.active = false;
            })
            .start();
    }

    private showMeteorEffect(pos: Vec3) {
        const meteor = new Node('Meteor');
        meteor.layer = Layers.Enum.UI_2D;
        const g = meteor.addComponent(Graphics);
        g.fillColor = new Color(255, 100, 50, 180);
        g.circle(0, 0, 80);
        g.fill();
        meteor.setPosition(new Vec3(pos.x, pos.y + 600, 0));
        this.node.addChild(meteor);
        tween(meteor)
            .to(0.3, { position: pos, scale: new Vec3(1.5, 1.5, 1) }, { easing: 'cubicIn' })
            .call(() => {
                g.clear();
                g.fillColor = new Color(255, 200, 100, 200);
                g.circle(0, 0, 120);
                g.fill();
            })
            .to(0.15, { scale: new Vec3(2.5, 2.5, 1) }, { easing: 'quadOut' })
            .call(() => {
                meteor.destroy();
            })
            .start();
    }

    private updateTargetStatuses(deltaTime: number) {
        let hudDirty = false;
        for (let i = this.targets.length - 1; i >= 0; i--) {
            const target = this.targets[i];
            if (target.frozenRounds > 0) {
                this.updateIceVisual(target, deltaTime);
            } else if (target.iceFxNode && target.iceFxNode.active) {
                this.resetIceVisual(target);
            }
            if (target.burnRemaining > 0) {
                target.burnRemaining = Math.max(0, target.burnRemaining - deltaTime);
                target.burnTickTimer += deltaTime;
                this.updateBurnVisual(target, deltaTime);
                while (target.burnTickTimer >= this.burnTickInterval && target.burnRemaining > 0) {
                    target.burnTickTimer -= this.burnTickInterval;
                    if (target.type !== 'bonus' && target.type !== 'bomb') {
                        const alive = this.applyDamageToTarget(target, this.burnTickDamage, true);
                        hudDirty = true;
                        if (!alive) {
                            break;
                        }
                    }
                }
                if (target.burnRemaining === 0) {
                    target.burnTickTimer = 0;
                    target.burnPulseTimer = 0;
                    this.resetBurnVisual(target);
                }
            } else if (target.burnFxNode && target.burnFxNode.active) {
                this.resetBurnVisual(target);
            }
        }
        if (hudDirty) {
            this.updateHud();
        }
    }

    private updateFrozenRounds() {
        for (const target of this.targets) {
            if (target.frozenRounds > 0) {
                target.frozenRounds -= 1;
                if (target.frozenRounds === 0) {
                    this.updateTargetVisual(target);
                }
            }
        }
    }

    private applyDamageToTarget(target: TargetData, damage: number, scoreGain: boolean) {
        if (damage <= 0) {
            return true;
        }
        // Apply damage multiplier
        const actualDamage = Math.max(1, Math.floor(damage * target.receivedDamageScale));
        target.hp -= actualDamage;
        if (scoreGain) {
            this.score += target.score;
        }
        if (target.type === 'normal' && target.label) {
            target.label.string = `${target.hp}`;
        }
        if (target.hp <= 0) {
            const index = this.targets.indexOf(target);
            if (index !== -1) {
                this.removeTargetAt(index);
            }
            return false;
        }
        this.playTargetHitEffect(target);
        return true;
    }

    private playTargetHitEffect(target: TargetData) {
        const node = target.node;
        node.setScale(new Vec3(1, 1, 1));
        tween(node)
            .to(0.06, { scale: new Vec3(1.08, 0.92, 1) }, { easing: 'quadOut' })
            .to(0.08, { scale: new Vec3(1, 1, 1) }, { easing: 'quadIn' })
            .start();
    }

    private applyBallStatusEffects(ball: BallData, target: TargetData) {
        if (ball.type === 'fire') {
            this.applyBurn(target);
        }
        if (ball.type === 'ice') {
            this.tryFreezeTarget(target);
        }
        if (ball.type === 'support') {
            this.applySupportDebuff(target);
        }
    }

    private applySupportDebuff(target: TargetData) {
        if (target.type === 'bonus' || target.type === 'bomb') {
            return;
        }
        target.receivedDamageScale += 0.3;
        // Visual feedback: darken color slightly to indicate vulnerability
        const sprite = target.node.getComponent(Sprite);
        if (sprite) {
            const c = sprite.color;
            sprite.color = new Color(c.r * 0.9, c.g * 0.9, c.b * 0.9, c.a);
        }
    }

    private applyBurn(target: TargetData) {
        if (target.type === 'bonus' || target.type === 'bomb') {
            return;
        }
        if (target.burnRemaining <= 0) {
            target.burnPulseTimer = 0;
        }
        target.burnRemaining = Math.max(target.burnRemaining, this.burnDuration);
        this.ensureBurnFx(target);
    }

    private tryFreezeTarget(target: TargetData) {
        if (target.type === 'bonus' || target.type === 'bomb') {
            return;
        }
        if (Math.random() <= this.freezeChance) {
            target.frozenRounds = Math.max(target.frozenRounds, this.freezeRounds);
            target.icePulseTimer = 0;
            this.ensureIceFx(target);
            this.updateTargetVisual(target);
        }
    }

    private updateTargetVisual(target: TargetData) {
        const sprite = target.node.getComponent(Sprite);
        if (sprite) {
            if (target.frozenRounds > 0) {
                sprite.color = new Color(120, 200, 255, 255);
                if (target.burnFxNode) {
                    target.burnFxNode.active = false;
                }
                const fx = this.ensureIceFx(target);
                fx.active = true;
            } else {
                sprite.color = this.getTargetColor(target.type, target.bonusBallType);
                if (target.burnRemaining > 0) {
                    this.ensureBurnFx(target);
                }
                if (target.iceFxNode) {
                    target.iceFxNode.active = false;
                }
            }
        }
    }

    private updateIceVisual(target: TargetData, deltaTime: number) {
        const sprite = target.node.getComponent(Sprite);
        if (!sprite) {
            return;
        }
        target.icePulseTimer += deltaTime;
        const pulse = (Math.sin(target.icePulseTimer * this.icePulseSpeed) + 1) * 0.5;
        const base = new Color(120, 200, 255, 255);
        const highlight = new Color(200, 240, 255, 255);
        sprite.color = this.mixColor(base, highlight, pulse);
        const fx = this.ensureIceFx(target);
        fx.active = true;
        const scale = 0.9 + pulse * 0.15;
        fx.setScale(new Vec3(scale, scale, 1));
        const g = fx.getComponent(Graphics);
        if (g) {
            g.clear();
            g.fillColor = this.mixColor(new Color(180, 230, 255, 140), new Color(220, 250, 255, 180), pulse);
            const w = target.size.x * 0.7;
            const h = target.size.y * 0.7;
            g.rect(-w * 0.5, -h * 0.5, w, h);
            g.fill();
        }
    }

    private resetIceVisual(target: TargetData) {
        if (target.iceFxNode) {
            target.iceFxNode.active = false;
        }
        if (target.frozenRounds > 0) {
            this.updateTargetVisual(target);
            return;
        }
        const sprite = target.node.getComponent(Sprite);
        if (sprite) {
            sprite.color = this.getTargetColor(target.type, target.bonusBallType);
        }
    }

    private ensureIceFx(target: TargetData) {
        if (target.iceFxNode) {
            return target.iceFxNode;
        }
        const fx = new Node('IceFx');
        fx.layer = Layers.Enum.UI_2D;
        fx.active = false;
        const g = fx.addComponent(Graphics);
        g.fillColor = new Color(180, 230, 255, 160);
        fx.setPosition(new Vec3(0, 0, 0));
        fx.setScale(new Vec3(1, 1, 1));
        target.node.addChild(fx);
        target.iceFxNode = fx;
        return fx;
    }

    private updateBurnVisual(target: TargetData, deltaTime: number) {
        if (target.frozenRounds > 0) {
            if (target.burnFxNode) {
                target.burnFxNode.active = false;
            }
            return;
        }
        const sprite = target.node.getComponent(Sprite);
        if (!sprite) {
            return;
        }
        target.burnPulseTimer += deltaTime;
        const pulse = (Math.sin(target.burnPulseTimer * this.burnPulseSpeed) + 1) * 0.5;
        const hot = new Color(255, 120, 60, 255);
        const warm = new Color(255, 190, 120, 255);
        sprite.color = this.mixColor(warm, hot, pulse);
        const fx = this.ensureBurnFx(target);
        fx.active = true;
        const scale = 0.85 + pulse * 0.25;
        fx.setScale(new Vec3(scale, scale, 1));
        const baseY = target.size.y * 0.35;
        fx.setPosition(new Vec3(0, baseY + pulse * 2, 0));
        const g = fx.getComponent(Graphics);
        if (g) {
            g.clear();
            g.fillColor = this.mixColor(new Color(255, 140, 80, 220), new Color(255, 220, 140, 220), pulse);
            const w = target.size.x * 0.35;
            const h = target.size.y * 0.6;
            g.moveTo(0, h * 0.5);
            g.lineTo(-w * 0.5, -h * 0.5);
            g.lineTo(w * 0.5, -h * 0.5);
            g.close();
            g.fill();
        }
    }

    private resetBurnVisual(target: TargetData) {
        if (target.burnFxNode) {
            target.burnFxNode.active = false;
        }
        if (target.frozenRounds > 0) {
            this.updateTargetVisual(target);
            return;
        }
        const sprite = target.node.getComponent(Sprite);
        if (sprite) {
            sprite.color = this.getTargetColor(target.type, target.bonusBallType);
        }
    }

    private ensureBurnFx(target: TargetData) {
        if (target.burnFxNode) {
            return target.burnFxNode;
        }
        const fx = new Node('BurnFx');
        fx.layer = Layers.Enum.UI_2D;
        fx.active = false;
        const g = fx.addComponent(Graphics);
        g.fillColor = new Color(255, 160, 90, 220);
        fx.setPosition(new Vec3(0, target.size.y * 0.35, 0));
        fx.setScale(new Vec3(1, 1, 1));
        target.node.addChild(fx);
        target.burnFxNode = fx;
        return fx;
    }

    private mixColor(a: Color, b: Color, t: number) {
        const clamped = this.clamp(t, 0, 1);
        const r = Math.round(a.r + (b.r - a.r) * clamped);
        const g = Math.round(a.g + (b.g - a.g) * clamped);
        const bVal = Math.round(a.b + (b.b - a.b) * clamped);
        const aVal = Math.round(a.a + (b.a - a.a) * clamped);
        return new Color(r, g, bVal, aVal);
    }

    private applyBombBallHit(position: Vec3, primary: TargetData) {
        this.applyDamageToTarget(primary, this.bombBallDamage, true);
        const radius = (this.gridCell.x + this.gridSpacing.x) * 1.2;
        for (let i = this.targets.length - 1; i >= 0; i--) {
            const target = this.targets[i];
            if (target === primary) {
                continue;
            }
            if (target.type === 'bonus' || target.type === 'bomb') {
                continue;
            }
            const targetPos = target.node.getPosition();
            const dist = Math.hypot(targetPos.x - position.x, targetPos.y - position.y);
            if (dist <= radius) {
                this.applyDamageToTarget(target, this.bombBallSplashDamage, true);
            }
        }
    }

    private nudgeBallForward(ball: BallData, target: TargetData) {
        const dir = ball.velocity.clone().normalize();
        const offset = Math.max(target.size.x, target.size.y) * 0.5 + this.ballRadius + 2;
        const pos = ball.node.getPosition();
        ball.node.setPosition(new Vec3(pos.x + dir.x * offset, pos.y + dir.y * offset, 0));
    }

    private explodeAt(position: Vec3) {
        const radius = (this.gridCell.x + this.gridSpacing.x) * 1.1;
        for (let i = this.targets.length - 1; i >= 0; i--) {
            const target = this.targets[i];
            const targetPos = target.node.getPosition();
            const dist = Math.hypot(targetPos.x - position.x, targetPos.y - position.y);
            if (dist <= radius) {
                this.removeTargetAt(i);
            }
        }
    }

    private collectBall(ball: BallData) {
        ball.active = false;
        if (this.comboLabel) {
            this.startComboHideDelay();
        }
        const pos = ball.node.getPosition();
        if (this.firstCollectedX === null) {
            this.firstCollectedX = pos.x;
        }
        ball.node.setPosition(new Vec3(pos.x, this.collectorY, 0));
    }

    private moveTargetsDown(lowestFrozenRow: number | null) {
        const stepY = this.gridCell.y + this.gridSpacing.y;
        for (const target of this.targets) {
            if (target.frozenRounds > 0) {
                continue;
            }
            const pos = target.node.getPosition();
            if (lowestFrozenRow !== null) {
                const row = Math.round((this.gridStart.y - pos.y) / stepY);
                if (row <= lowestFrozenRow) {
                    continue;
                }
            }
            target.node.setPosition(new Vec3(pos.x, pos.y - stepY, 0));
        }
    }

    private checkFailLine() {
        const failLineY = this.playAreaBottomY + 10;
        for (const target of this.targets) {
            const pos = target.node.getPosition();
            const halfH = target.size.y * 0.5;
            if (pos.y - halfH <= failLineY) {
                return true;
            }
        }
        return false;
    }

    private computeGridLayout() {
        const margin = 0;
        const availableWidth = this.visibleSize.width - margin * 2;
        const totalWidth = this.gridCols * this.targetSize.x + (this.gridCols - 1) * this.targetSpacing.x;
        const scale = availableWidth / totalWidth;
        this.gridCell = new Vec2(this.targetSize.x * scale, this.targetSize.y * scale);
        this.gridSpacing = new Vec2(this.targetSpacing.x * scale, this.targetSpacing.y * scale);
        const gridTotalWidth = this.gridCols * this.gridCell.x + (this.gridCols - 1) * this.gridSpacing.x;
        const startX = -gridTotalWidth * 0.5 + this.gridCell.x * 0.5;
        const startY = this.playAreaTopY - this.gridCell.y * 0.5;
        this.gridStart = new Vec2(startX, startY);
    }

    private spawnInitialRows(rowCount: number) {
        const stepY = this.gridCell.y + this.gridSpacing.y;
        for (let i = 0; i < rowCount; i++) {
            const y = this.gridStart.y - i * stepY;
            this.spawnRowAt(y);
        }
    }

    private spawnRow() {
        this.spawnRowAt(this.gridStart.y, true);
    }

    private spawnRowAt(y: number, animate = false) {
        const stepY = this.gridCell.y + this.gridSpacing.y;
        const startY = animate ? y + stepY : y;
        for (let col = 0; col < this.gridCols; col++) {
            if (Math.random() < 0.15) {
                continue;
            }
            const type = this.rollTargetType();
            const hp = type === 'normal' ? this.round + Math.floor(Math.random() * 2) : 1;
            const score = type === 'normal' ? 10 : type === 'bonus' ? 20 : type === 'bomb' ? 30 : 15;
            const x = this.gridStart.x + col * (this.gridCell.x + this.gridSpacing.x);
            const bonusBallType = type === 'bonus' ? this.rollBonusBallType() : null;
            const target = this.createTarget(type, hp, score, new Vec3(x, startY, 0), bonusBallType);
            if (animate && target) {
                tween(target.node)
                    .to(this.rowEnterDuration, { position: new Vec3(x, y, 0) }, { easing: 'quadOut' })
                    .start();
            }
        }
    }

    private rollTargetType(): TargetType {
        const r = Math.random();
        if (r < 0.1) {
            return 'bonus';
        }
        if (r < 0.18) {
            return 'bomb';
        }
        if (r < 0.25) {
            return 'bouncer';
        }
        return 'normal';
    }

    private rollBonusBallType(): BallType {
        const r = Math.random();
        if (r < 0.3) {
            return 'normal';
        }
        if (r < 0.45) {
            return 'fire';
        }
        if (r < 0.6) {
            return 'ice';
        }
        if (r < 0.7) {
            return 'bomb';
        }
        if (r < 0.8) {
            return 'pierce';
        }
        if (r < 0.9) {
            return 'split';
        }
        return 'support';
    }

    private getLowestFrozenRowIndex() {
        const stepY = this.gridCell.y + this.gridSpacing.y;
        let lowestRow: number | null = null;
        for (const target of this.targets) {
            if (target.frozenRounds <= 0) {
                continue;
            }
            const pos = target.node.getPosition();
            const row = Math.round((this.gridStart.y - pos.y) / stepY);
            if (lowestRow === null || row > lowestRow) {
                lowestRow = row;
            }
        }
        return lowestRow;
    }

    private createTarget(type: TargetType, hp: number, score: number, position: Vec3, bonusBallType: BallType | null) {
        if (!this.targetsRoot) {
            return null;
        }
        const node = this.createSpriteNode('Target', this.targetFrame, this.gridCell.x, this.gridCell.y, this.targetsRoot);
        node.setPosition(position);
        const sprite = node.getComponent(Sprite);
        if (sprite) {
            sprite.color = this.getTargetColor(type, bonusBallType);
        }
        let label: Label | null = null;
        const normalSize = Math.round(this.gridCell.y * 0.55);
        const tagSize = Math.round(this.gridCell.y * 0.45);
        if (type === 'normal') {
            label = this.createLabelNode('HpLabel', new Vec3(0, 0, 0), normalSize, Color.WHITE, node);
            label.string = `${hp}`;
            label.horizontalAlign = 1;
        } else {
            label = this.createLabelNode('TagLabel', new Vec3(0, 0, 0), tagSize, Color.WHITE, node);
            label.string = type === 'bonus' ? this.getBonusLabel(bonusBallType || 'normal') : type === 'bomb' ? '炸弹' : '反弹';
            label.horizontalAlign = 1;
        }
        const data: TargetData = {
            node,
            type,
            hp,
            score,
            size: this.gridCell.clone(),
            label,
            bonusBallType,
            burnRemaining: 0,
            burnTickTimer: 0,
            burnPulseTimer: 0,
            frozenRounds: 0,
            burnFxNode: null,
            icePulseTimer: 0,
            iceFxNode: null,
            receivedDamageScale: 1.0,
        };
        this.targets.push(data);
        return data;
    }

    private getTargetColor(type: TargetType, bonusBallType: BallType | null) {
        if (type === 'bonus') {
            return this.getBonusColor(bonusBallType || 'normal');
        }
        if (type === 'bomb') {
            return new Color(255, 140, 120, 255);
        }
        if (type === 'bouncer') {
            return new Color(140, 180, 255, 255);
        }
        return new Color(200, 200, 200, 255);
    }

    private getBonusLabel(type: BallType) {
        if (type === 'fire') {
            return '加火';
        }
        if (type === 'ice') {
            return '加冰';
        }
        if (type === 'bomb') {
            return '加爆';
        }
        if (type === 'pierce') {
            return '加穿';
        }
        if (type === 'split') {
            return '加裂';
        }
        if (type === 'support') {
            return '加辅';
        }
        return '加普';
    }

    private getBonusColor(type: BallType) {
        if (type === 'fire') {
            return new Color(255, 150, 120, 255);
        }
        if (type === 'ice') {
            return new Color(120, 210, 255, 255);
        }
        if (type === 'bomb') {
            return new Color(255, 110, 110, 255);
        }
        if (type === 'pierce') {
            return new Color(160, 240, 170, 255);
        }
        if (type === 'split') {
            return new Color(180, 120, 255, 255);
        }
        if (type === 'support') {
            return new Color(255, 220, 120, 255);
        }
        return new Color(120, 240, 180, 255);
    }

    private getBallColor(type: BallType) {
        if (type === 'fire') {
            return new Color(255, 120, 80, 255);
        }
        if (type === 'ice') {
            return new Color(120, 200, 255, 255);
        }
        if (type === 'bomb') {
            return new Color(255, 90, 90, 255);
        }
        if (type === 'pierce') {
            return new Color(160, 240, 170, 255);
        }
        if (type === 'split') {
            return new Color(180, 80, 255, 255);
        }
        if (type === 'support') {
            return new Color(255, 200, 60, 255);
        }
        return new Color(245, 245, 245, 255);
    }

    private removeTargetAt(index: number) {
        const target = this.targets[index];
        target.node.destroy();
        this.targets.splice(index, 1);
    }

    private updateAimGuide() {
        if (!this.aimGraphics || !this.shooterNode) {
            return;
        }
        this.aimGraphics.clear();
        const origin = this.getShootOrigin();
        const dir = this.aimDir.clone().normalize();
        const end = this.getAimEndPoint(origin, dir);
        const length = Math.hypot(end.x - origin.x, end.y - origin.y);
        const step = 16;
        const dash = 10;
        this.aimGraphics.lineWidth = 4;
        this.aimGraphics.strokeColor = new Color(120, 220, 255, 255);
        let t = 0;
        while (t < length) {
            const tEnd = Math.min(length, t + dash);
            const p1 = new Vec3(origin.x + dir.x * t, origin.y + dir.y * t, 0);
            const p2 = new Vec3(origin.x + dir.x * tEnd, origin.y + dir.y * tEnd, 0);
            this.aimGraphics.moveTo(p1.x, p1.y);
            this.aimGraphics.lineTo(p2.x, p2.y);
            t += step;
        }
        this.aimGraphics.stroke();
    }

    private clearAimGuide() {
        if (this.aimGraphics) {
            this.aimGraphics.clear();
        }
    }

    private getAimEndPoint(origin: Vec3, dir: Vec2) {
        const maxDist = Math.max(this.visibleSize.width, this.visibleSize.height);
        let minDist = maxDist;
        const halfW = this.visibleSize.width * 0.5;
        const halfH = this.visibleSize.height * 0.5;
        const leftX = -halfW + this.ballRadius;
        const rightX = halfW - this.ballRadius;
        const topY = this.playAreaTopY - this.ballRadius;
        if (Math.abs(dir.x) > 0.0001) {
            const tLeft = (leftX - origin.x) / dir.x;
            if (tLeft > 0) {
                const y = origin.y + dir.y * tLeft;
                if (y <= topY) {
                    minDist = Math.min(minDist, tLeft);
                }
            }
            const tRight = (rightX - origin.x) / dir.x;
            if (tRight > 0) {
                const y = origin.y + dir.y * tRight;
                if (y <= topY) {
                    minDist = Math.min(minDist, tRight);
                }
            }
        }
        if (dir.y > 0.0001) {
            const tTop = (topY - origin.y) / dir.y;
            if (tTop > 0) {
                const x = origin.x + dir.x * tTop;
                if (x >= leftX && x <= rightX) {
                    minDist = Math.min(minDist, tTop);
                }
            }
        }
        const targetHit = this.getRayTargetHit(origin, dir);
        if (targetHit !== null) {
            minDist = Math.min(minDist, targetHit);
        }
        return new Vec3(origin.x + dir.x * minDist, origin.y + dir.y * minDist, 0);
    }

    private getRayTargetHit(origin: Vec3, dir: Vec2) {
        let minDist: number | null = null;
        for (const target of this.targets) {
            const center = target.node.getPosition();
            const half = new Vec2(target.size.x * 0.5 + this.ballRadius, target.size.y * 0.5 + this.ballRadius);
            const hit = this.rayAabb(origin, dir, center, half);
            if (hit !== null) {
                if (minDist === null || hit < minDist) {
                    minDist = hit;
                }
            }
        }
        return minDist;
    }

    private rayAabb(origin: Vec3, dir: Vec2, center: Vec3, half: Vec2) {
        let tMin = -Infinity;
        let tMax = Infinity;
        if (Math.abs(dir.x) < 0.0001) {
            if (origin.x < center.x - half.x || origin.x > center.x + half.x) {
                return null;
            }
        } else {
            const t1 = (center.x - half.x - origin.x) / dir.x;
            const t2 = (center.x + half.x - origin.x) / dir.x;
            tMin = Math.max(tMin, Math.min(t1, t2));
            tMax = Math.min(tMax, Math.max(t1, t2));
        }
        if (Math.abs(dir.y) < 0.0001) {
            if (origin.y < center.y - half.y || origin.y > center.y + half.y) {
                return null;
            }
        } else {
            const t1 = (center.y - half.y - origin.y) / dir.y;
            const t2 = (center.y + half.y - origin.y) / dir.y;
            tMin = Math.max(tMin, Math.min(t1, t2));
            tMax = Math.min(tMax, Math.max(t1, t2));
        }
        if (tMax < Math.max(tMin, 0)) {
            return null;
        }
        const dist = tMin >= 0 ? tMin : tMax;
        return dist >= 0 ? dist : null;
    }

    private clampAimDir(dir: Vec2) {
        if (dir.lengthSqr() < 0.001) {
            return new Vec2(0, 1);
        }
        let angle = Math.atan2(dir.y, dir.x) * 180 / Math.PI;
        if (angle < 0) {
            angle += 360;
        }
        if (angle > 180) {
            angle = 180;
        }
        const minA = this.minAimAngle;
        const maxA = 180 - this.minAimAngle;
        angle = this.clamp(angle, minA, maxA);
        const rad = angle * Math.PI / 180;
        return new Vec2(Math.cos(rad), Math.sin(rad));
    }

    private enforceMinBounceAngle(velocity: Vec2) {
        const speed = velocity.length();
        if (speed < 0.001) {
            return velocity;
        }
        const minAngleRad = this.minBounceAngle * Math.PI / 180;
        const minY = Math.tan(minAngleRad) * Math.abs(velocity.x);
        let vy = velocity.y;
        if (Math.abs(vy) < minY) {
            vy = Math.sign(vy || 1) * minY;
        }
        const fixed = new Vec2(velocity.x, vy).normalize().multiplyScalar(speed);
        return fixed;
    }

    private clearTargets() {
        this.targets.forEach((target) => target.node.destroy());
        this.targets = [];
    }

    private clearBalls() {
        this.balls.forEach((ball) => ball.node.destroy());
        this.balls = [];
    }

    private createSpriteNode(name: string, frame: SpriteFrame | null, width: number, height: number, parent?: Node) {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        const sprite = node.addComponent(Sprite);
        sprite.spriteFrame = frame;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        const transform = node.getComponent(UITransform) || node.addComponent(UITransform);
        transform.setContentSize(width, height);
        node.setPosition(new Vec3(0, 0, 0));
        (parent || this.node).addChild(node);
        return node;
    }

    private createLabelNode(name: string, position: Vec3, fontSize: number, color: Color, parent?: Node) {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        const label = node.addComponent(Label);
        label.fontSize = fontSize;
        label.lineHeight = Math.round(fontSize * 1.25);
        label.color = color;
        label.string = '';
        const transform = node.getComponent(UITransform) || node.addComponent(UITransform);
        transform.setContentSize(300, label.lineHeight + 10);
        node.setPosition(position);
        (parent || this.node).addChild(node);
        return label;
    }

    private clamp(value: number, min: number, max: number) {
        return Math.max(min, Math.min(max, value));
    }

    private loadSpriteFrame(path: string) {
        return new Promise<SpriteFrame>((resolve) => {
            resources.load(path, Texture2D, (err, asset) => {
                if (err || !asset) {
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

    onDestroy() {
        input.off(Input.EventType.MOUSE_MOVE, this.onMouseMove, this);
        input.off(Input.EventType.MOUSE_DOWN, this.onMouseDown, this);
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        view.off('canvas-resize', this.onViewResize, this);
    }
}
